# A tree in leaf: solid wood for the sitemap, leaves for pages opened

Status: built 12 December 2026 (unreleased).
Since then: each page's wood also carries its route's colour line and a stop for its label ([routes](2026-12-12-tree-routes-design.md)).

## Why

Since tests went to `stash/`, the tree had one way to tell a page the browser opened from one it never reached: dark wood or pale, see-through wood with a dotted heart. Pale wood read as a tree half missing, and the pictures coming in showed as wood darkening, which is hard to see. A tree that is whole from the start and comes into leaf as its pages are opened reads at a glance, and growing leaves are a natural sign of work under way.

## What it does

- **The sitemap is solid wood.** Every page's branch is drawn the same, whatever its status: no pale wood, no see-through stretch, no dotted heart. The tree is the sitemap, whole from the first frame.
- **It looks like a real tree.** Bark is grey-brown, darker and older down the trunk. Fine twigs grow off every page's branch, alternating sides and turning up towards the light, some forking once. The trunk and limbs thicken with what they carry, but more gently than area alone would give, so the trunk stays sturdy without dwarfing the crown, and twigs never thin to wires. Stems bend a little each their own way instead of running as smooth arcs.
- **A page the browser opened is in leaf**: rounded clumps of many small leaves at its twigs' ends and its tip, so the crown reads as foliage with gaps where the wood shows through. Leaves grow on all the wood that is a page's: its own stem, most of it on a page without children and from a third of the way up on one with them, and the limbs its children share before they part, so the crown is in leaf inside as well as at its rim. A page with child pages carries one smaller clump where its children leave it. Home is in leaf on its limbs and the top of its trunk, where the crown begins; the lower trunk stays bare. Leaves come in seven close greens, lit from the upper right: each clump is lighter on its sun side and darker under and inside it, and the clumps on the crown's sunny side lighter than those in its shade. The darkest leaves of each clump sit behind the wood, the rest in front of it.
- **A pending page is bare**: its wood and twigs, no leaves, like a branch in winter, and its label a little muted. Details still says which kind of pending and what to do next.
- **Leaves grow.** On a first visit the wood grows first, then the leaves come in, sweeping up from the trunk to the crown. Each page's leaves open clump by clump from its base outwards, each with a slight overshoot as it unfolds. Twigs grow with the wood they leave.
- **Leaf outlines are the loading.** While the garden takes a page's picture, that page's leaves appear as hairline outlines with a faint green wash, drawn in from its base outwards, and a soft band of light runs through them from base to tip until the picture comes in. Then they fill in and open, each leaf's green growing inside its outline as the outline fades. A page whose picture fails loses its outlines again. On a first visit, too, each leaf's outline comes a moment ahead of its green. The line under its label ("Taking its picture… 4 of 27") stays; the violet glow goes.
- **Leaves follow the tree.** They are laid out from each page's own stem in whatever tree is drawn, so they ride along while the tree moves into a new shape. A page that comes into a snapshot already opened grows its leaves in; one that goes pending loses them.
- **Leaves mute with the wood.** Under a hover the other pages' leaves and twigs fade with their wood; under a search, the pages that don't match fade too.

## Decisions

- **Green comes back, for leaves.** Green had been kept for test results, which are set aside. It now means a page the browser opened, on the tree only. Red stays with test results. If tests come back, their marks need another look than green leaves.
- **Leaves for pictures, not for tests.** The stashed leaves (`stash/src/viewer/leaves.js`) were one per test, with clusters, badges and buttons. These are decoration on a page's branch: no buttons, no counts, no words. The page's label and its stretch of wood stay the things you hover and click; twigs and leaves are never hit.
- **No words change**, apart from those already in the table. Nothing a person reads says "leaf".
- **Clumps, not sprays.** A spray of large leaves in pairs read as a fern, not a tree, and left most of the wood bare. Many small leaves in shaded clumps give the crown its volume at any size; they are too small for veins or stalks, so each is a plain pointed blade.
- **Twigs are decoration on the page's own stretch**: they belong to its section only in that they mute with it. Its hover shape, hit test and seams are its stem and limbs, as before.
- **Laid out once per tree.** A page's twigs and leaves are worked out from its stem when the tree is built and kept with it; a fully grown page is drawn from paths kept per green, so a still tree costs a few fills a page. Only a tree moving into a new shape lays them out every frame.
- **Growth is a per-page value** easing towards a target (1 when opened, 0 otherwise), with a second value for the outlines (1 while the page is being pictured, 0 otherwise), so every change (a first visit, a snapshot, a picture coming in or failing, a new journey) is one smooth motion. Under reduced motion leaves and outlines appear and go at once, and no light runs through the outlines.

## Built from

- `src/viewer/leaves.js` (new: twigs and clumps, their growth and drawing), `model.js` (every stem drawn as solid wood; gentler girth; stems that bend), `core.js` and `theme.js` (grey-brown bark, seven greens), `draw-tree.js` (the dotted heart, the fill and the glow gone; the shaded leaves drawn before the wood, twigs and the rest after), `sections.js` (the hovered stem the same for every page), `viewer.css` (a pending page's label muted).
