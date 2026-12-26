# Chinese New Year on the tree

Status: built on 25 December 2026. The tree got its own shape, and one ingot a plot in place of piles, on 26 December, and so did the young trees of an open plot, in both seasons.

The tree dresses for Chinese New Year as it does for Christmas: decoration that changes nothing the tree says.

- **A plum in flower.** Plum blossom opens around the New Year, and its branches are hung with red pockets. Its outline is that of the trees in New Year paintings: a trunk that winds, and a crown wider and lower than the ordinary tree's that sweeps to one side. It is the ordinary layout reshaped, so each page keeps its neighbours. The wood is darker and bends more, and leaves are blossom. A kumquat, as traditional, would have looked like the ordinary green tree with orange dots; a peach can't be told from a plum at this size.
- **Red pockets are the nodes.** Hung by a thread, as a fir's baubles are. All are red, with 福 (good fortune) in gold as a round paper cut, drawn as a shape since not every computer has a font for it. The seal on the flap carries the page's line colour. A pending page's is an outline.
- **Gold ingots are the presents.** One for each plot, about as large as its present at Christmas (small for one page, larger for more), solid and seen from the presents' angle. Each is turned its own way, from its plot's name, never so far that an end hides the other, and they stand clear of one another. Presents are turned the same way. It tumbles off as the plot opens. Piles of an ingot a page were too small to read.
- **An open plot is in season too.** Its young trees are small plums in flower with a red pocket for each page, as at Christmas they are small firs with a star, lights and silver baubles. They grow where the ingot lay. A tree of one page would be a bare pole with a tuft, so it gets boughs that only carry blossom.
- **Petals** fall behind everything in place of snow. No star, lights, lanterns or costumes.

## When

It is on by itself from two weeks before New Year's Day to the Lantern Festival, two weeks after. It never meets Christmas's season: the earliest New Year's Day is 21 January. The dates are a table to 2050, since Intl's Chinese calendar puts 2027 and 2030 a day out. After 2050 the season doesn't come until the table is extended.

Both switches, a star and a red lantern, are in the footer from 1 December to the Lantern Festival, for now, so either tree can be had through the whole of it. One is on at most; turning off the one that is on brings the ordinary tree back. What is kept in the browser is only what differs from the season's own: a choice made at Christmas doesn't stop the New Year coming, but a season turned off stays off.

`VIBEGARDEN_LUNAR_NEW_YEAR=1` has it at any time of year and `0` never.

## How

`src/viewer/plum.js` is the tree, `src/viewer/new-year.js` what it wears and its dates, and `src/viewer/festive.js` the seasons and switches. How far a tree is a plum (`m.plum`) runs from 0 to 1 in a move, so each leaf opens into a flower in a moment of its own while the wood bends. `src/viewer/season-move.js` turns one season's tree into another: to or from the fir both trees are drawn, one opening from the foot up as the other folds away, and nodes, presents and ingots shrink away and grow in, so nothing swaps in one frame.
