# One list down the left: an open page's changes are Changes, filtered

Status: built 17 December 2026, released in 0.6.2. It changes how [a page's history](2026-12-16-page-history-design.md) looks and is named; what is in it, and where it comes from, stays as it was.
Since then (24 December 2026): in a live garden the list has only those of the changes listed in Changes that show something on the page, not its whole history ([fixed five](2026-12-24-fixed-five-design.md)).

## Why

Opening a page swapped the list down the left for another: higher, narrower, under another button in another place, with another name (**History**) and another look (a stem with nodes, folded under "46 changes"). Both hold the same thing, the app's changes, one for all the pages and one for the page that is open. A person going from the tree to a page and back had to learn it twice.

## What it is

**One list, one place.** The panel and its **Changes** button stay exactly where they are when a page opens; what is in the list changes, with no slide or fade of the panel. It is open or closed as the person left it, on the tree or on a page: one choice (`vibegarden:changes`). Both are a quarter of the window wide (288 to 420 px, where Changes was up to a third), so a page beside the list on a 1440 px window is still over 1,024 px wide: the app's own desktop.

**The same rows.** Under their days, the newest at the foot, the person's prompt at the right and what was done as a card under its maker. It is called "Changes to Pricing", so the name says it is filtered.

**What reading one page needs:**

- **A card is one button.** In Changes a card has a button for each page it changed. Here every card is about this page, so a click anywhere on it, its prompt included, shows the page before and after. It carries the same mark as those buttons, and says which part changed when it wasn't the page's own file ("in LandingNav").
- **Nothing is folded.** The list reads at once, from the newest up. When the page was created and how many changes there were since stay over it ("114 changes since Jan 23, 2026"); a click there goes to the first.
- **Live is always there**, at the foot, where Changes has the box for a prompt: the page as it is now, and the way back from before and after.
- **The one shown is marked**, in the colour its page has over Before and After, with its commit, its lines and **See the commit**.

**Timeline**, a button over the list beside that count, turns it into the timeline it was: each change a node on a stem, with its words, who and the day, under their months, about half again as many on screen. The chat is for reading what was asked and done; this is for running an eye down it. It is off until asked for, then kept in this browser (`vibegarden:timeline`).

- A prompt's node is filled and a commit's is hollow, which the chat says with a bubble.
- The stem runs from Created into Live, whose own mark it ends at. Live, the bar and the header don't move or change between the two.
- Switching keeps the place. The change shown, else the one at the top of the list, stays where it is, and the others close up on it or open out from it. At the foot it stays at the foot.
- The changes are no longer folded under a button: asking for the timeline is asking for the list.
- Only an open page's list has it. In Changes a row can be several pages, each its own button, which a line on a stem has no room for.

**One before and after.** A change opens the same view from either list (`visual.js`): the same maker, words and pages over it. A change the two lists both have is described from the app's copy, so it reads the same whichever was clicked.

## Left out

- The box for the next prompt, until sending is built. An open page has **Edit page** and **Ask an agent**.
