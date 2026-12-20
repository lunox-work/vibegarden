# Branch sections

Date: 2026-12-06
Status: built 6 December 2026, released in 0.1.0.

Since then: the accent this record calls gold is indigo (`src/viewer/theme.js`). The replay card is a tube map and takes no clicks on wood ([tube map card](../../stash/docs/specs/2026-12-07-tube-map-card-design.md)). A click on a section opens the page with `choose(id)`; a folded cluster's click zooms in on its section, and a lone leaf shows a small picture on hover. Labels try four points along the stem and three distances before they give up (`src/viewer/points.js`).

Since then (12 December 2026): leaves, folded clusters, the replay and its card were set aside ([the stash](../../stash/README.md)). A section is still a page's stretch of wood; a click on it, or on its label, opens the page's picture, and nothing zooms in on a section.

Since then (13 December 2026): the hover and the click moved off the wood onto a node at the end of each page's stem, with a 14 px target round it; the section still lights as below when its node is hovered ([nodes](2026-12-13-tree-nodes-design.md)).

The model's geometry does not change; this is a viewer change.

## Why

A page is drawn as a 5 px dot at the end of its branch. The dot is the only thing that can be clicked, it is hard to hit on short branches and in the card, and it says nothing about the wood that carries it. The concept treats a page as a section of the tree. The viewer should do the same: a page is its stretch of wood, and that stretch is what you hover, click and select.

## What a section is

- A page's section is its own stem (`n.segment`) plus every limb on the way to its children's own stems: the union of `k.limbs` over its children `k`. Limbs can nest, a limb forking into further limbs, and all of them belong to the page they grow out of. A page with several children therefore owns a fork-shaped piece of wood, ending where each child's own stem begins.
- Every piece of wood belongs to exactly one page. The root's section is the trunk and the limbs at its first fork.
- A limb belongs to the page it grows out of, never to the children it carries. The gold selection path is unchanged: it still runs along a page's limbs (`n.limbs`) and stem from the root.
- Each section is one cached `Path2D`, built with `stemPath` from the same curves and radii that draw the wood, so a highlight lies exactly on the bark. It is rebuilt when the model is rebuilt, not every frame.

## Look

- **The dot goes.** The `.pt i` element and its styles are removed.
- **Collars.** Where a page's own stem leaves its parent's wood (the start of `n.segment`), a collar is drawn: a thin ring round the stem, a shadow line with a lit line beside it, bowed towards the tip, no stronger than the lit flank the bark has now. A swell was tried and dropped: where a child's colour differs from its parent's it read as a knot. Collars grow in with the wood. They let you count the pages at rest without hovering.
- **At rest** the wood keeps its colours: walked and dry wood, and the dotted heart on pages not tested yet. Nothing else marks a section.
- **Drawn shape.** What is hit is the whole stretch, but what is drawn for a section runs collar to collar: its own stem from its collar, its limbs, and its children's stems up to their collars, in its own wood's colour. At rest both ends are seams bowed towards the tip like the collars (0.3 of the girth deep); hovered, its base takes in the whole oval of its cut face. Limbs start round, so a fork's outline has no step.
- **Hover** (revised twice on 2026-12-06 at the user's request): the rest of the tree mutes and the hovered section is drawn round, in place, and shines.
  - Muting: all wood goes under a paper-coloured veil, filled once so overlapping stems do not darken, with the hovered section cut out of it. Other pages' leaves drop to about a third, their shown labels and cluster badges to 0.38, and the gold selection path to 40%.
  - Easing: each hovered page fades in and out on its own (about 110 ms in, 200 ms out), so moving from one stretch to the next crossfades; the mute fades out more slowly (260 ms), so crossing the gap between stretches does not flash the tree. Labels and badges fade over 0.22 s. Under reduced motion it all switches.
  - The section is drawn again above the veil, so wood of other pages that crosses it stays behind. It is shaded round like a cylinder: a soft dark down one flank, a soft light down the other and a narrow sheen, each blurred to the stem's girth, lighter on pale dry wood so it does not go muddy. Just inside its outer edge runs a thin layer of bark with the pale cambium under it; it fades out at the seams, where the wood goes on. At its base shows its cut face, the stem seen end-on: bark, a thin green cambium ring, pale wood with growth rings (once the stem is 7 px across on screen), and the pith. A faint close shadow keeps it off the veiled wood. A first try lifted it out as a sawn log with a drop shadow, hard stripes of shading and cut ends at both ends; it read as a stump and was dropped, but the user asked for the cut face back.
  - Shine: a soft warm glow and a thin sap-gold rim round its sides, lit brighter on the side the light comes from, fading out at the seams. On each fresh hover a glint sweeps from the base to the farthest wood, eased, along the rim with a sheen across the wood, then every 3.2 s. Under reduced motion there is no glint.
  - Its label shows.
- **Selected:** the section takes a gold tint and a gold edge with a soft glow, collar to collar. The gold path from the root up to it stays.
- **Focused by keyboard:** a gold dashed edge around the section, and its label.
- **Search and filters:** sections that do not match are drawn at about 30% opacity, replacing `.pt.dim`. Matches get a gold edge, replacing `.pt.match`.
- **Motion:** the dot's `pop` and `nudge` become a short brightening of the section that fades out. Under reduced motion there is none.

## Labels

- Labels stay horizontal. A label sits beside the middle of the page's own stem, not its limbs, on the side away from its parent.
- `labelPass` keeps its rules: the selected page and matches first, then nearest the trunk, then heaviest; each label tries its own side, then the other, and never covers another label or a cluster badge. The obstacles that were dots become the collars and the stem midpoints.

## Interaction

- **Click and pan.** The stage stays draggable everywhere, wood included. A press and release that moves less than 3 px over a section opens that page, as clicking its dot did (`choose(id, { tests: true })`). Anything more pans. A drag that starts on wood never opens a page.
- **What wins under the pointer**, top first:
  1. leaves and cluster badges (DOM buttons, unchanged)
  2. labels
  3. sections
  4. ground, which pans

  Hovering a leaf, or a cluster badge, lights the page it grows on; the leaf itself takes no hover look. Its click still opens the leaf.
- **Hit area** (widened 2026-12-06 at the user's request, so thin branches are easy to find). What is hit is what is drawn, collar to collar: each seam is a flat end, so just past a page's collar ring the wood is the next page's (before this, a stem was hit from where it starts inside its parent's tip, and the pointer just below a ring still lit the page above it). Inside wood, the section whose centre line is nearest wins. Off the wood, the section whose bark is nearest wins, up to 32 screen pixels away (widened again from 18 at the user's request): the space between branches is split down the middle, and a thick trunk does not crowd out a thin branch beside it. The same rule applies at every zoom and in the card, including the 128×104 phone card.
- **No flicker.** The section lit now stays lit while the pointer is in the same kind of place (in wood, or off it) and no more than 5 px nearer another. Crossing a drawn edge or a seam switches at once. A click opens what is lit. A mouse swept across the crown with a small wobble switched back and forth 4 times in about 11,000 moves, against 11 without this (measured at 18 px); the rest were leaves and labels, which always light their own page.
- **Cursor:** a pointer over a section, the grab hand elsewhere.
- **Touch:** no hover. One tap opens the page.
- **When:** sections become hittable at the moment the dots used to fade in (`showPoints`), once the tree has grown.

## Keyboard and screen readers

- The `.pt` buttons stay in the DOM, invisible and in their present order, with their present aria-labels. They carry the label and take keyboard focus.
- Tab moves from page to page. Enter opens the focused page. `[` and `]` step through leaves as before.
- Focus is drawn on the canvas, as described under Look. The button's own outline is not shown.

## Other modes

- **Card:** the map card draws sections too. Clicking one opens that page.
- **Replay:** the page at the current step is drawn with the selected look, in place of the shrunken dot.

## Testing

- Geometry, in the browser through `renderHtml(graph, { testHooks: true })`, which exposes `window.vibegardenTest` (the viewer runs in one closed scope, so there is no other way in):
  - Every segment and every limb belongs to exactly one page.
  - A limb belongs to the page it grows out of.
  - Where two hit areas overlap, the hit test picks the nearest centre line.
  - At a small window, a point a few pixels off a thin stem's bark hits that page; empty sky hits nothing.
- Interaction:
  - A click at the midpoint of a page's stem opens that page.
  - A drag that starts on wood pans the camera and opens no page.
  - A click on a short stretch when fully zoomed out opens that page.
  - Tab moves focus to the next page, and the focused button has its aria-label.
- By eye: `npm run preview` at 1440, 1000 and 390 px wide. Move a real pointer over sections, forks and leaves; still screenshots are not enough.

## Not changing

- The model's geometry: where branches grow, their curves and their girth.
- Leaves, clusters and the key.
- Curved, map-style labels along branches.
- Hovering a row in the outline to light its section.
