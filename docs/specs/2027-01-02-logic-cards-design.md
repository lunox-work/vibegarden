# A change with logic is a card

Status: built 2 January 2027, not released.

Adds to [logic for every change](2027-01-01-logic-for-all-design.md) and [build between](2026-12-30-build-between-design.md).

## Why

An open gap gave each change a line, with its logic under it in the same small type. Those whose logic changed are the ones worth reading, and they looked like the rest. A click on one went straight to building it, so there was no way to read more than three of its lines first.

## What a person sees

- In an open gap, a change whose logic changed is **a card**: its words, "2 logic", who made it and its day. A change to who gets in stands on it without opening it. The others stay lines, in their place by date.
- **A click opens the card** to all of its logic, five lines and then "3 more". Nothing is built.
- On the open card, **Find visual changes**, with "It can take a minute or more." beside it. It does what a click on a line does: the change is compared, in its turn, and is a card of the list from then on.
- **The card says what came of it**: "1 visual" beside "2 logic", and a click opens the before and after. Where nothing is seen to change it says "No visible changes" ("No visible changes seen" where part of a page couldn't be seen), and "There is no before and after of this change." where no version could be opened. Until now a card with logic said nothing of its pages then.

The user asked for this button, which is why it is there though features here add none.

## How

- `src/viewer/gaps.js`: `gapItem` gives a card (`gapCard`) or a line (`gapLine`). `gapRow` keeps every item that says the same, so that neither the click nor the keyboard's place is lost as the garden says something else.
- `between` in `src/host/stops.mjs` gives up to 40 lines of logic for a change, in place of 3.
- `fillChange` in `src/viewer/changes.js` says how the pages came out on the card of a change a person asked for (`added`), once it is ready.

## Checks

- `test/changes-view.test.mjs`: lines that become cards under the keyboard, one opened and folded, one that looks for visual changes, each of the ways that can come out, and one that couldn't be started.
- On a small app: one change came out as "1 visual", three as "No visible changes", in 5 to 11 s each.
- By eye at 1440, 1000 and 390 px.
