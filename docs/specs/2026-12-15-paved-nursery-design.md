# A paved bed round the trunk, its saplings grouped by kind

Status: built 15 December 2026, released in 0.6.0. It changes the sapling of 14 December (its lasting decision is in [architecture](../architecture.md#decisions)): the nursery in front of the trunk and the furrow rows give way to the paved bed, and a sapling up close gives way to its group opening in place.
Since then (15 December 2026): the bed opens from the active journey’s fitted tree. An open group’s trail has a back-to-sitemap button and, with multiple journeys, a **Journey** selector.
Since then (24 December 2026): the way back from an open group is the arrow at the far left, as from an open page; the house is gone from the trail.

Built as below, with these changes: the bed is the tree's ground, so it stays put when the lens goes round to a person (as the tree does) and turns only when a stone opens, the lens with it in a garden; the grown saplings stand in a row across the front of their stone rather than spread over it; and the canvas reads "Sign-in: 3 pages no link reaches yet: each page is a button". Then the bed was laid in grass: a stone only where saplings stand (no centre stone, no plain stones), grass on every side of each, and on one tree a round of grass under the bed in place of the earth.

Since then: the stones are plots of tilled soil (brown earth with furrows along them, a little raised), and a sapling at rest is drawn as a sapling (a slender stem with pairs of leaves, its first page's node at its tip); its young tree is drawn only as its plot opens, fading in over the sapling as it grows, and back.

Since then: a resting sapling is a small seedling with a short green stem and two broad leaves. The stem rises from the soil as the leaves open (2026-12-15).

Since then (18 December 2026): the grown saplings stand in a fenced grid of cells, not a row: see [the fenced plot](2026-12-18-fenced-plot-design.md).

Since then (18 December 2026): the main tree no longer recedes but burrows into the lawn where it stands, the seedlings sink and the young trees push up out of their cells, each with soil thrown up; the move takes 1.3 s: see [the burrow](2026-12-18-burrow-design.md).

Since then: opening a plot contracts the lawn around it. The main tree, people and other plots recede towards the back of the lawn. The selected soil rounds out as it turns, taking the furrows and seedling roots with it. Clicking outside the soil returns to the garden.

Since then: as a plot opens, each seedling's green stem gives way to bark. Branches extend from the trunk, leaves unfold along their sprigs, and the seedling's first pair folds away. Neighboring seedlings start a little apart over a one-second growth phase that runs backward when the plot closes (2026-12-15).

Since then: when a journey changes, shared plots slide to their new positions and seedlings ride with them. Plots and seedlings unique to one journey fade in or out. Choosing a journey from an open plot closes the plot before the lens turns (2026-12-15).

Since then: the saplings are called [helper pages](2026-12-15-names-on-grass-design.md), lettered in the grass round the bed while a plot is in hand. A plot's hover line is a card that says what they are, an open plot has the same words under it, and the plot's button and the canvas say "helper pages" in place of "pages no link reaches yet" (2026-12-15).

Since then: as the seedlings grow, the open plot rounds into a low disc of soil set into a larger platform of grass, with the same raised edge and perspective as the main lawn. A group shares a wider oval under its row of trees.

Since then: the seedling's paired leaves curve at different angles, with a pale vein visible up close. A shallow mound at its foot gives way to the roots as the stem grows into bark.

Since then: the nursery plot takes hover, keyboard focus and clicks in tree view. Its seedlings show their page nodes and labels once the plot opens.

Since then: growth starts during the zoom, soon after the plot begins to turn. The return reverses the growth while the camera pulls out. Each move lasts 720 ms, or happens instantly with reduced motion.

## Why

Saplings (pictured pages no link leads to) stand in a nursery in front of the trunk. An app can have tens of them, and they say nothing about each other: `/login`, `/reset-password` and `/verify-email` stand apart, between `/terms` and `/changelog/2024`, though a person thinks of them as one thing, the sign-in. Opening one shows one page and its children. Seeing a whole kind of page takes one trip per sapling.

A round paving kit gives the ground an order: a centre stone round the trunk, then rings of stones. One stone per kind of page puts like with like, and opening a stone shows all of that kind at once.

## What it does

### The paved bed

- **Where.** A round bed of buff sandstone paving at the trunk's foot, inside the ring of trodden grass where the people stand. It is seen at the lawn's slant (the garden's 2:1 view) and turns with the lawn as the lens goes round. The one tree of a single journey gets the same bed, at the same slant, on a small round of ground in place of the horizon's furrow rows (`drawFurrows` goes). With one journey there are no people and no lens moves for them, but the bed still turns under the tree when a stone is opened (below). Fallen pieces lie on the grass beyond the bed.
- **Colour.** Warm ochre and grey, the stones' joints a shade darker, lit from the right as the rest of the garden is. Never red or terracotta, never green.
- **Shape.** A centre stone round the trunk's foot, then one or two rings. Each group of saplings gets one stone, its arc sized by how many saplings it holds, never under 40°. A ring takes groups in order until the next would go under 40°; the rest go to the outer ring, whose stones are larger. Where a ring has arc left over, plain stones fill it, so the ring is always whole. One group is a single ring with plain stones round the rest.
- **The bed's size.** Its outer edge stays inside the people's ring and clears the crown's widest tips on screen as today's nursery does, so the tree never shrinks to make room for it. Saplings share one scale across the bed, worked out as today (`SAPLING_ROOM`, `SAPLING_LEAST`), and stand spread over their own stone, none over another.
- **Saplings on the stones.** As today: small young trees with the brown earth mound, swaying from their foot, their first page with a node and a label, quiet past 8 (`SAPLING_QUIET`). A sapling on a stone behind the trunk is drawn before the trunk, one in front after it.

### Groups

Each sapling goes into one group by its first page's path, and takes every page under it along.

1. **Known kinds first.** A fixed list matches any part of the path, exactly or as the start of a part followed by `-` (`reset-password` matches `reset`):
   - **Sign-in**: login, signin, sign-in, logout, signout, signup, sign-up, register, reset, forgot, verify, password, auth, magic-link, otp, callback.
   - **Legal**: terms, tos, privacy, cookies, imprint, legal, gdpr.
   - **Help**: help, faq, support, contact, docs.
   - **Account**: account, profile, settings, preferences.
   - **Errors**: 404, not-found, error, 500, maintenance.

   The first kind in that order wins, so `/account/reset-password` is Sign-in.
2. **Then by the first part of the path.** `/changelog`, `/changelog/2024` and `/changelog/archive` are one group, named as the page `/changelog` would be named ("Changelog").
3. **At most 8 groups.** Past 8, the groups with fewest saplings join one group named **Other pages**, smallest first, until 8 are left. Kinds are kept before path groups when sizes tie.

Groups go round the bed in a fixed order: the kinds in the order above, then path groups by name, then Other pages. They start in front of the trunk and go round both ways in turn, as saplings do today. The same set of saplings always lays out the same way.

### Pointing at a stone

- **Where it takes a pointer.** Where the tree's pages take clicks: in a person's view, and on the one tree of a single journey. Round everyone the bed is drawn but stays quiet, and a click goes into the view of the person in front, as today.
- **Hover and focus.** Pointing at a stone, or at a sapling on it, lights the stone with a soft warm glow on the paving (ochre, not green) and shows a short line beside it: "Sign-in · 3 pages" ("1 page"). A sapling under the pointer shows its own label. Its **No link here yet** card opens on keyboard focus. Each stone with saplings is a keyboard button, in tab order after the tree's pages, with the label "Sign-in, 3 pages no link reaches yet: see them up close" and the tooltip "See them up close". Plain stones take no pointer.

### Opening a stone

A click on a stone, on one of its saplings, or Enter on its button, opens it. The saplings grow where they stand, in the one scene (see Decisions):

1. **In, as one move** (about a second). The lens turns the short way round until the stone is in front of the trunk, and the camera flies down onto the stone at the same time, fitting it to the view. With one journey only the bed turns, under the tree, as the lawn does in a garden. The main tree pales, as the others' pages do round a person's view, and its nodes and labels go. The people stay where they stand, faded, as in a person's view.
2. **Then the saplings grow** (about 0.8 s, once the camera has landed). Each sapling on the stone grows where it stands, about its own foot: the same young tree drawn bigger, so nothing changes shape. Each grows to fill its share of the stone's width on screen, never past its young tree's own full size, and never over a neighbour's crown. Saplings further back are drawn first.
3. **Then the labels.** Every page on the grown saplings gets its node and its label (`hushed` is off for them), and each becomes a tree like any other: its pages are buttons that open the page, its labels show on hover, its cards say "No link here yet" and **Ask an agent**, search finds them, Details works.

While a stone is open:

- **The trail** reads **Everyone** › **Member · Signed in** › **Sign-in** in a garden, and the house › **Sign-in** with one journey.
- **The canvas** reads "Sign-in: 3 pages no link reaches yet, and the pages under them: each page is a button".
- **An open page's Esc** goes back to the open stone.

### Going back

**Esc**, **f**, the journey's crumb or the house in the trail, a wheel or pinch out past the fitted view, or a click on the pale tree or on the bed outside the open stone runs the same steps in reverse: the labels go, the saplings shrink back into the ground to their small size, then the camera pulls out, the lens (or, with one journey, the bed) turns back to where it was, and the tree comes back sharp. **Everyone** goes back first and then out. Going back is cut short if another stone is clicked meanwhile: the move goes on from where it is to the new stone.

### What ends it at once

Changing journey, opening a page outside the stone (from search or a link), or a live update that plants one of its saplings on the tree (it gained a link) or leaves the stone with no saplings. The view jumps to the tree at rest, with no move.

**Reduced motion**: no turn, no flight, no growth. The view changes at once, to the stone open with its saplings grown, and back.

## What goes

- **A sapling up close** (`openSapling`, `closeSapling`, `paintBack` and the tree drawn as a picture behind, in `src/viewer/sapling.js`). A click on a sapling opens its stone instead. `dropSapling`'s cases move to the stone.
- **The nursery in front of the trunk** and **the furrow rows** on one tree's horizon (`drawFurrows`). Saplings go round the trunk on the bed.

What stays: a sapling is still its young tree drawn small (`plantSapling`, `youngCrown`), with its earth mound, sway, quiet crowd, one button at rest and its card.

## Decisions

- **Grow in place, in one scene.** The saplings' pages are already in the tree's model, drawn small with their labels hidden. Growing them where they stand keeps labels, hit testing, search, Details and an open page working unchanged, and the main tree stays live behind them, so the lens can turn with it. Swapping to a forest of the stone and keeping the tree as a picture (as up close did) can't turn with the lens; an overlay would need every tree feature again.
- **Group by kind before path.** A sign-in is spread over many first parts (`/login`, `/reset-password`, `/auth/callback`). Paths alone would give each its own stone.
- **Eight stones at most.** Two rings of stones never under 40° hold about 8 before they read as rubble. A tail of single pages reads better as one **Other pages** stone.
- **Turn the lens rather than look through the trunk.** A stone behind the trunk is half hidden by it. Bringing it in front means every stone opens the same way.
- **Stones are warm, never green or red.** Green is the leaves' and the lawn's, red the test results'.

## Words

Added to the table in AGENTS.md before building: the group names (**Sign-in**, **Legal**, **Help**, **Account**, **Errors**, **Other pages**, and a path group named as its page is), the hover line "Sign-in · 3 pages" ("1 page"), the stone's button label "Sign-in, 3 pages no link reaches yet: see them up close" and tooltip "See them up close", the trail, and the canvas's label while open. The sapling's own button ("Changelog, /changelog, no link here yet: see it up close") keeps its words. The words "paving", "bed", "stone", "segment", "sapling", "pot", "nursery" and "young tree" are not shown.

## Testing

- **Groups** (a pure function, through `TEST_HOOKS`): known kinds by any part and by prefix, the first kind winning, path groups, the cap of 8 with **Other pages**, and the same order every time.
- **Layout**: every stone with saplings is at least 40°, rings are whole, no two saplings overlap, the bed clears the people's ring, and a single journey draws the bed and no furrows.
- **Opening and back**, in a garden and with one journey: the lens ends with the stone in front, the saplings' pages get nodes and labels only once grown, a page on them opens, Esc from that page comes back to the stone, and back restores the lens angle and the tree at rest. Ends at once on a journey change and on a live update that plants a sapling. Reduced motion jumps.
- **Words**: the hover line, the button's label and the trail as above, and none of the words that are not shown.
- **By eye**: `npm run preview` at 1440, 1000 and 390 px, with a fixture holding saplings of several kinds, and the lab's garden.
