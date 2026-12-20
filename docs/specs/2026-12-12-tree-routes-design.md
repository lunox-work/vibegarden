# Routes on the tree: which branch leads where

Status: built 12 December 2026, released in 0.6.0.
Since then: a vein means a person can click their way to the page, by links the browser saw ([marks](2026-12-12-tree-marks-design.md)). Only those pages have a line, a colour and a stop; a page without one has a muted leader and a muted dot in the Sitemap panel. A line carries on into the first child its page links to, and a page reached from another branch starts its line at a hollow ring up its own stem. "Every stop looks the same whatever the page's status" still holds for the pages that have one.
Since then: every page ends in one node at the end of its stem, the same circle for all, filled or hollow as its page was opened or is pending, in its route colour or muted ink; the interchange pill, the entry ring and the leaders are gone, each label sits level with its node, and the node, not the wood, is what a pointer finds ([nodes](2026-12-13-tree-nodes-design.md), 2026-12-13).
Since then (14 December 2026): there is no Sitemap panel. The tree is the sitemap, its pages buttons and found by search, and a journey is picked by its tree in the garden and named in the trail of where you are. A search result's dot now says what the Sitemap's did: filled or a ring, in its line's colour.

Since then: dotted veins lead to pending nodes. They use the parent's route colour when the browser saw that link from the parent, and muted ink otherwise. A shared limb carries dots when it has no solid vein (2026-12-15).

Since then: a route line takes the pointer. Hover lights the opened pages linked from its source, and a click opens the source ([edge hover](2026-12-15-route-edge-hover-design.md), 2026-12-15).

Since then: pending veins use longer, rounded dashes with the same gaps.

Since then: a shared limb extends the longest uninterrupted solid line beyond its fork, measured along the wood. At a fork, other colours start beneath the continuing line so its centre stays visible.

Since then (20 December 2026): of the design below, the single veins, the eight colours and how they are given out, Home's charcoal line and the veins growing in last still hold (`src/viewer/routes.js`). The interchange pills, the leaders, the Sitemap panel's dots and "dashed lines left out" are gone, as the lines above say.

## Why

The tree in leaf looks like a tree, but it can't be navigated: once grown, the leaves hide the forks, and each label floats beside its stem with nothing tying it there, so it isn't clear which branch leads to which page, or where a page's children go next. The Sitemap panel reads like a tube map, with a colour for each route, and the tree didn't use those colours at all.

## What it does

- **A line for each route.** A page's colour is the line it is on (the same as its dot in the Sitemap panel): the first child keeps its parent's colour, so a main line runs on, and a side branch is a new line starting from its parent.
- **Single lines, as on a metro map.** Each line is one vein down the middle of the wood, over the leaves, inside a slim paper rim; lines never run side by side, as on the Singapore MRT map, which was the model. A page's own stem carries its line. A limb carries the line that goes on through it: its parent's, when a page beyond it continues that line, else the line of the heaviest page it leads to. Home's line runs up the trunk from the ground. A vein is a third of its stem's girth, so it swells on a big limb and tapers to the tip as the wood does, between 1.6 px and 6 px across.
- **Stops and interchanges.** Each page is a stop at the end of its own stem, where its children's limbs leave it, so an interchange sits on the fork it names; a hairline leader in its colour ties it to its label. A page on its line alone is a dot in that colour, ringed with paper. A page from which other lines start is an interchange: a filled pill, as the MRT map draws its station codes, level, its first cell over the stem in the page's own colour and then a cell for each line on the wood that leaves that fork, left to right. It lists only the lines touching the fork, not every line reachable beyond it: where a limb divides further up and more lines start there, those are not in the pill (a first version listed every child's line, so Home's pill carried the whole palette), with a hairline of paper between and a paper rim round it. The pill reaches towards the label, which the label pass sets clear of it. Every stop looks the same whatever the page's status: leaves already say which pages were opened, and a pending label is muted.
- **A hover is the old trail.** While a page is hovered, every line and stop fades out with the rest of the tree, and the page shows as it did before the lines: its way from the ground as a pale vein with its light running up it, and its own stretch of wood lifted. A first version drew the way again in its route colours, on to the page's children, over the trail; it said more than a hover asks, and hid the trail. The lines come back as the hover fades.
- **Small trees stay wood.** The veins' limits, leaders and stops thin as the tree is drawn smaller, down to half size, so a phone or a long app shows wood with lines on it rather than a cluster of dots.
- **The veins grow in last.** On a first visit, or when a tree grows afresh, the wood grows, the leaves come in, and only then do the veins run up from the ground along the wood, over a second, each stop coming in as its vein reaches it. A tree moving into a new shape keeps its veins; under reduced motion they are there at once.
- **Search** mutes the lines and stops of pages that don't match.

## Decisions

- **Eight colours of high contrast, as on the MRT map, without its red and green.** The route colours are cobalt, brown, navy, magenta, sky, purple, amber and pink, with Home's line in charcoal (grey at night): blues, plum, violet, ochre and ink, as AGENTS.md allows for routes; green stays the leaves' and nothing is red. Each has a lighter night colour. They were chosen by measured difference (CIEDE2000): no two closer than 12.7 by day or night, against 5.9 for the six muted colours before, and none near the leaves' greens; the order they are given out in keeps each well apart from the next, by day, at night and for red-green colour blindness. The Sitemap panel's dots use the same colours.
- **Colours given out so a big app stays readable.** A first child carries on its parent's line; each other child starts a new line in a colour its parent and siblings don't have, then the colour used least so far, then the next in the palette after its last sibling's. Pages are coloured level by level from Home, so no corner of the tree uses the palette up. Lines leaving one page never share a colour until it has more than eight children.
- **Marks, not targets.** Lines and stops are never hit: the page's stretch of wood and its label stay what is hovered and clicked.
- **Stops at the forks.** A stop marks where a page's own stem ends: there its children leave, so an interchange's cells sit on the fork where those lines start, and a leaf page's stop is its tip. A first version put each stop where its label sat, partway along the stem; an interchange there sat away from the fork it named and read as confusing. The label pass (`points.js`) now tries the stem's end first and steps back along it only when that spot is taken, and a hairline leader runs from the stop to wherever the label lands.
- **Strands side by side were tried and dropped.** A strand for every line through a piece of wood let each line be followed from the ground, but the trunk became a bundle of five or six coloured lines; single lines with interchanges read more clearly, as on the MRT map.
- **Dashed lines for pending pages, codes and a key by line were left out.** A dashed vein would bring back the dotted heart the leafy tree took away, and the pills carry no codes, and codes or a key by line need words the viewer doesn't have; each is a change of its own if wanted.
- **Layout unchanged.** Branches can still cross where the crown places an inner page between another branch's pages; the lines make that readable, and a layout that never crosses is a change of its own.

## Built from

- `src/viewer/routes.js` (new: the lines, the stops and interchange pills, their fading under a hover, the growth), `draw-tree.js` (lines after the leaves, stops last), `points.js` (labels tried at the stem's end first, each label's spot along its stem kept as `labelT` for the leader, and set clear of an interchange pill), `render.mjs` (the part, after `leaves.js`).
