# A change with logic is a card

Status: built 2 January 2027, not released.

Adds to [logic for every change](2027-01-01-logic-for-all-design.md) and [build between](2026-12-30-build-between-design.md).

## Why

The changes between the five whose logic changed are the ones worth reading, and they were folded away with the rest: a row said "5 changes between · 1 changed logic", and its lines looked alike. A click on one went straight to building it, so its logic could not be read first beyond three lines.

## What a person sees

- A change whose logic changed is in no folded row. It stands in the list **as a card**, in its place by date, and the rest is folded on either side of it: "2 changes between", the card, "2 changes between". Where nothing is left beside it there is no row.
- The card has who made it, its day, its words and "2 logic". A change to who gets in stands on it without opening it. Cards in a row by the same maker on the same day have one name over them, as commits always had.
- **A click opens the card** to all of its logic, five lines and then "3 more", with "Logic is read from the code: some is missed, and a line can be wrong." Nothing is built.
- On the open card, **Find visual changes**, with "It can take a minute or more." beside it. It does what a click on a folded line does: the change is compared in its turn, and its card says **Building** in the same place.
- **The card says what came of it**: "1 visual" beside "2 logic", and a click opens the before and after. Where nothing is seen to change it says "No visible changes" ("No visible changes seen" where part of a page couldn't be seen), and "There is no before and after of this change." where no version could be opened. Until now a card with logic said nothing of its pages then.

Folded rows no longer say how many changed logic, nor who gets in: no change that is known to have either is in one.

The user asked for the button, which is why it is there though features here add none.

## How

- `parted` in `src/host/stops.mjs` parts each gap at the changes with logic, once all of the gap is read, so that cards don't come in one by one. `gaps` in the list are what is left, `{ older, newer, n }`, where either end may be such a card. `logic` has the cards, each with up to 40 lines and `after`, what stands right before it. `between` answers for the gaps as they are parted.
- `renderChanges` in `src/viewer/changes.js` goes from one to the next by those. `src/viewer/gaps.js` draws the card (`logicCard`). One that comes in parts a gap the person has open: both parts stay open, with the lines in hand, and the keyboard goes on from the line it was on.
- `fillChange` says how the pages came out on the card of a change a person asked for (`added`), once it is ready.

## Cost

The list is sent again only when it says something else. On an app of 339 commits it has 38 such cards, 22 KB.

## Checks

- `test/stops.test.mjs`: where each gap is parted, all at once; one built, one that holds something else now, and a start from zero.
- `test/changes-view.test.mjs`: the cards and what is folded between them, one that comes in under the keyboard, one opened and folded, one that looks for visual changes, each of the ways that can come out, and one that couldn't be started.
- On a small app, with the button clicked: one change came out as "1 visual" and the others as "No visible changes", in 5 to 16 s each.
- By eye at 1440, 1000 and 390 px.
