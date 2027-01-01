# A change with logic is a card

Status: built 2 January 2027, not released.

Adds to [logic for every change](2027-01-01-logic-for-all-design.md) and [build between](2026-12-30-build-between-design.md).

## Why

The changes between the five whose logic changed are the ones worth reading, and they were folded away with the rest: a row said "5 changes between · 1 changed logic", and its lines looked alike. A click on one went straight to building it, so its logic could not be read first beyond three lines.

## What a person sees

- A change whose logic changed is in no folded row. It stands in the list **as a card**, in its place by date, and the rest is folded on either side of it: "2 changes between", the card, "2 changes between". Where nothing is left beside it there is no row.
- The card has who made it, its day, its words and "2 logic". A change to who gets in stands on it without opening it. Cards in a row by the same maker on the same day have one name over them, as commits always had.
- **A click opens it in the tree's place**, as it does any other change: all of its logic, five lines and then "3 more", with "Logic is read from the code: some is missed, and a line can be wrong." Nothing is built, and the card stays as it is.
- Over its logic, **Find visual changes**, with "It can take a minute or more." beside it: the change is compared in its turn.
- **What isn't known yet is in grey, and what is stays.** The card says **Building** in the same place, a grey shape beside "2 logic". The open change has the shape of a page before and after where its pages will stand, over the same lines. So has any change opened while none of its pages is in.
- **The card says what came of it**: "1 visual" beside "2 logic". Where nothing is seen to change it says "No visible changes" ("No visible changes seen" where part of a page couldn't be seen), and "There is no before and after of this change." where no version could be opened. Until now a card with logic said nothing of its pages then.

Folded rows no longer say how many changed logic, nor who gets in: no change that is known to have either is in one.

### The folded rows

- **One change alone is never folded**: it stands there as its dotted card.
- A row is a line, "12 changes between", the same folded and open. Open, it has **Build all** at its end, and **each change is the same card as any other, in a dotted outline**: nothing of it is built. Who made them and the day stand once over those of one maker and day, and stay in view while the list is scrolled through them.
- **A click on one builds its day**: every change of that day in this row, by whoever made it, the one that was clicked first. Nothing opens. Until now a click on a line built that one alone.
- While a day is pointed at its date becomes **Build 3**, which does the same. Under a finger it stands beside the date. **Build all** builds all of the row and nothing of another. The same day past a card with logic is another row, and isn't built with it.
- **What was asked for opens once it is in, and only where there is something to show.** Until then, and where nothing changed or no version could be opened, its card says so and is nothing to click. One whose logic stood there before opens to that all along. The garden's own five open as they did.
- They are built one at a time, the newest first, after what was asked for before. There is no way to stop them but to start from zero.

The user asked for each of these buttons, which is why they are there though features here add none.

## How

- `parted` in `src/host/stops.mjs` parts each gap at the changes with logic, once all of the gap is read, so that cards don't come in one by one. `gaps` in the list are what is left, `{ older, newer, n }`, with the change itself (`rows`) where there is one, where either end may be such a card. `logic` has the cards, each with up to 40 `lines` (`linesLeft`: how many more) and `after`, what stands right before it. `between` answers for the gaps as they are parted. One asked for keeps its `lines` in the list, for until its comparison has read them. `add` takes several, all or none of them.
- `renderChanges` in `src/viewer/changes.js` goes from one to the next by those. `src/viewer/gaps.js` draws the cards (`bareCard`), the days (`gapDay`) and what builds (`gapAskFor`). One that leaves a gap the person has open parts it: both parts stay open, with the lines in hand, and the keyboard goes on from the card it was on.
- `foundOf` in `src/viewer/ready.js` is a card of logic that isn't built, `looksNow` one being looked at because a person asked, and `opensNow` whether a click opens one. `wholeAgain` in `src/viewer/whole-change.js` draws both: `wholeFind` the button, `wholeComing` the grey shape. Nothing of one that isn't built is compared as it is opened. Its address (`#change=…`) opens it again on a reload.
- `fillChange` says how the pages came out on the card of a change a person asked for (`added`), once it is ready.

## Cost

The list is sent again only when it says something else. On an app of 339 commits it has 38 such cards, 22 KB.

## Checks

- `test/stops.test.mjs`: where each gap is parted, all at once; one built, one that holds something else now, and a start from zero.
- `test/changes-view.test.mjs`: the cards and what is folded between them, one that comes in under the keyboard, one opened, one that looks for visual changes with what is in grey meanwhile, each of the ways that can come out, one that couldn't be started, the changes of a day and of a whole row built, and what a click does before, while and after one is.
- On a small app, with the button clicked: one change came out as "1 visual" and the others as "No visible changes", in 5 to 16 s each.
- By eye at 1440, 1000 and 390 px.
