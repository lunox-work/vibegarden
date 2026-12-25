# The viewer's shell: a top bar, a column and a timeline

Status: built 18 December 2026, released in 0.6.2. Directed change by change by the person in one session; this records what was decided.

Since then: one arrow at the far left of the bar is the way back, from an open page and from an open group of pages alike, on a phone at the top left; the tree icon stands beside it on an open page, and the house icon is gone (24 December 2026). The tree icon stands before the page's title in the bar, and the arrow, with Vibegarden's own icon after it, on the line over the list that names the page (25 December 2026).

## What changed

Past a phone (wider than 680 px) the viewer is laid out like an app builder:

- **A top bar.** On the left the app's name with the user it shows, as a menu: the app's name, its first commit, and "See the app as" with a row for each user (and, under the user shown, each of its states). It replaces the Person and State pickers in the trail and the fit-the-tree button, which stay on a phone. On the right, **Timeline** and the column's fold.
- **A column.** Changes is the left column, open until folded from the bar, on the tree and beside an open page alike. Beside an open page it is the same list filtered to the changes that touched that page, that page's button first on each card, with the change shown before and after lit. (Since then, 25 December 2026: not while a change is looked through page by page by its own buttons: it stays the app's list, under “In change”.) A page's own history sheet stays on a phone.
- **A timeline layover.** The timeline opens in its own panel over the garden instead of a toggle inside the list.
- **The list's days.** No sticky day heading: the first change of a day names its maker again with the day beside the name.
- **An open page.** No card inside a card: the page's address and its controls at the top, **Back to live** there while an older version is open, one screen-size button that steps through desktop, tablet and phone, and the tree icon by the page's name back to the sitemap.
- **Colours and shapes.** Day and night palettes reworked for contrast, outlines blended into the background, one rounding throughout, filled icons.
- **The dev panel.** Fewer lines, filled icons on its tabs (tree, history, settings) and resets; the lunox tab is called settings; no copy button.

## Decisions

- Each user's person on the lawn wears its own colour, and the same colour marks the user in the menu.
- A card left open on the app's list stays open while the column is filtered to a page it isn't on.
- The last change's message under a closed Changes button is a phone's alone: past a phone the column is there.

## Words

The rows "the top bar and its menu" and "an open page's history" in [Words people see](../words.md).
