# Welcome: the first visit

Status: built 24 December 2026, released in 0.6.13.

The card that says what the tree is ("Your whole app") showed only to someone who pointed at the trunk. A person who has just opened their first garden doesn't know to do that. So the first time, the garden says it unasked, and shows where the words live.

## What it does

Once the tree has grown and is still:

1. Light climbs the trunk and runs out along every branch, as when the trunk is in hand, and the person whose journey it is waves.
2. The card opens out of the app's tag on the trunk to the middle of the view, up to 1.6 times its size, a sprig on its edge. The garden fades a little behind it and its words come in one after another.
3. After about eight seconds it drifts down like a leaf to its usual place beside the trunk, and rests there three seconds. On a phone, which has no room there, it skips this.
4. It goes back into the tag, which glints twice. Its last line has said so: "You’ll find this again on the trunk."

## Decisions

- **Out of the trunk and back into it.** Where the card comes from and goes to is the answer to "where do I find that again?", so it needs no button and no tour.
- **The same card, moved.** `welcome.js` only places the card `turf.js` already draws, and lights the tree with its light. The words are kept in one place.
- **It holds nothing up.** It takes no pointer. A click, a key or a scroll does what it always does, and sends the card home at once.
- **Once per app and browser** (`vibegarden:<app>:welcomed`), kept once the card has been out. Put away before that, it comes on the next visit.
- **It waits its turn**: for a tree with pages, at rest, with nothing in hand, no tape over it and no tip about the preview's room. Its time is counted in frames drawn, so none of it passes in a hidden tab.
- **A browser driven by a program** (`navigator.webdriver`) is told nothing: tests and pictures of the garden see it at rest.
- **Reduced motion**: the card stands in its usual place for twelve seconds, the light still, and nothing moves.
