# Follow the links from a route edge

Status: built 15 December 2026, released in 0.6.0.
Since then: the preview follows the edge under the pointer. A stem highlights its source and end page, and a shared limb highlights the pages its vein carries. Other labels fade away. A pending target retains its dashed vein. Animated trails are reserved for browser-observed links to opened pages.

Hovering a line on the tree shows where its source page can take you. The source and its opened, directly linked destinations light up in blue. Light follows the wood where a destination branches from the source and crosses the crown when the browser saw a link to another branch. The tree brings their labels forward where there is room. Reduced motion shows the same links with steady light.

The source of a shared limb is the page it grows from. A solid stem uses the recorded linking page as its source. The trunk opens its own page. A dotted stem uses a browser-observed link from its parent if there is one. It can also start at a linking page elsewhere on the tree, or use its tree parent for a branch with no known link. A detached dotted stem needs an observed link to have a source. The preview shows only browser-observed links to opened pages.

A click or tap on the line opens the source in the garden. A node or label at the same point still opens its own page. The closest visible line wins between forks, and a drag pans the tree. The same sign-in and garden interaction rules apply to lines and nodes.

The viewer uses the existing journey graph, line geometry, and trail animation. Verify source selection across branches, exclusion of pending destinations, node priority, and drag behavior in the sample, then check the sample and live lab at desktop and phone sizes.
