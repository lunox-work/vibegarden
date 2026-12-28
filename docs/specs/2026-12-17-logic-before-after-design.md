# Logic changes, before and after

Status: built 17 December 2026, released in 0.6.2.

Since then (23 December 2026, [every backend change says something](2026-12-23-backend-changes-design.md)): a rule is on the pages that use the name it is in, not on every page that reaches its file; code behind the pages that no rule says has a line of its own.

Since then (24 December 2026): over the two pages, what comes from the code looks like a terminal, so nobody takes it for a visual change. A pin is four corners round its part in place of the dashes, with its value and "behind the scenes" on a dark line (`> 60`), the words that were "from the code"; the groups read from the code and the migrations have a `>_` before their heading and monospaced lines, and a line pointed at turns into the dark line its tag is.

Since then (24 December 2026): in the card a rule is a line opening on its code, among the change's **Logic changes**, with no value cards; those are over the pages, and in the tree's place for a change on no page.

Since then (25 December 2026): logic comes last. A page's rules stand under its two pictures, not over them, and what changed on none of a change's pages stands after all of them.

Since then (27 December 2026): a page that looks the same has no pictures. Two that are one said nothing, and a pin on them is gone with them: pins are on pages that also look different. Its lines are all it shows; for a whole change they stand after the other pages, each with the pages it is on.

Since then (28 December 2026): for a whole change, a line on several of its pages (a menu in the layout round them) stands once, after all of the pages, with the pages it is on; a page opened by itself still has all of its lines.

Since then (28 December 2026, later): over the pages each line is a row of its own, in the viewer's own type and not a terminal's: what changed on the left, what it does now beside it. No line opens on its code any more, there, in the card or under what was asked: the garden is for people who don't read code ([decision](../architecture.md#decisions)). The two value cards are gone, since the line says both values; “×10” stands after them. Only the tags on the pages still look like a terminal.

A page that looks different opens as two pictures with what changed outlined. Logic that changed is only words: a rule from the code is one line ("Max upload size: 10 MB → 100 MB, from the code"), and a [behaviour example](2026-12-16-behavior-history-design.md) is two lists of values. This design shows a logic change as a Before and an After too, in whichever way suits it.

## What the person sees

Each change takes the first of these that it can:

| | When | Before and After |
|---|---|---|
| 1 | A behaviour example covers the change | **Two frames of outcomes**: the response status as a chip (`200` → `422`), each value that changed large, the rest quiet under it |
| 2 | A field or link rule whose part is found on both pages | **Pins on the pages**: a dashed tag on that field, link or button in each picture, Before with the old value, After with the new |
| 3 | Any other rule | **Value cards**: two small frames with the value large; a bar to scale with the ratio (×10) where both are numbers in the same unit, the words that differ where they are words, a switch for optional → required |
| 4 | Under every rule | **The code**: a fold with the lines that hold the rule in each version, the file and line, the value marked |

The code is open, in place of the cards, where the value isn't plain: a pattern, an object, an address built from parts.

### Where

- **Over a page's Before and After**, where the rules stand now, each in its own way.
- **Behaviour** stays in the card of the change, above its rules, as the stronger evidence. An example's view draws into one place at a time, so it isn't over the page too.
- **In the card of the change**, at rest the one line it has now. Opened, each rule has its cards and its code: the card has no pictures to pin it on.

### Pins say where they come from

No browser saw a rule, so a pin is never an outline. It is dashed, with "from the code" on it, and never counted as a visible change. A pin goes only where the part is certain:

- **A field rule** (required, min, max, length, pattern, file types): a field whose label is the rule's label.
- **A link rule**: a link or button with the same words. A component may draw a button as a link, so the words tell them apart, not the kind.
- **A redirect**: the top edge of the page, with where it leads.
- **A limit**: never pinned. Nothing in the code says which part it limits.

Two parts that could be the one, or a part on one side only, give no pins: the rule falls to value cards. Nothing is guessed.

Pointing at a rule's line lights its pins, and a click brings them into view in both frames, as a group's line does. With more than three rules on a page, pins show only while their rule is pointed at. A page shows five rules, then "N more", like its groups.

## How it is carried

### The host

`src/change-rules.mjs` has each rule's node already, and records three more things of it. The key that pairs two rules doesn't change.

- `code`: for each side, the file, the first line and the lines of the statement holding the rule, at most eight, with the value's place in them.
- `match`: what to look for on the page. A field rule gives its label's words, a link rule its kind (link or button) and words, a redirect `page`. A limit gives none.
- `plain`: false for a pattern, an object or an address built from parts.

Kept rules are read once more: the store's version for rules goes up.

`src/change-pins.mjs` is new: a rule's `match` and the two sides' parts, kept at each freeze (`store.parts`), give a box on each side or none. Same kind of part, the same label (`n`) or words (`x`); two candidates on a side give none. No browser, git or files.

`src/visual-history.mjs` passes `kind`, `file`, `code` and `plain` with each rule (`saidRule` drops them today). A page's answer gives each of its rules its `pins`. The card's rules have no pins, since the card has no pictures.

### The viewer

- `src/viewer/rule-views.js` is a new part, after `said.js` in `PARTS`: `ruleView(rule)` takes pins, cards or code in the order above, with `valueCards` and `codeFold`. `rulesPanel` and `rulesInCard` call it where they draw `ruleLine` now.
- Pins are drawn by the same layer over the frames that draws the outlines (`areas` in `visual.js`), as a dashed mark of their own.
- `src/viewer/logic.js`: `logicSide` draws a frame in place of its list. What it asks the host, the history of when it changed, keeping and replaying stay as they are.
- Every new word goes into [Words people see](../words.md) first ("The code", the ratio, "N more").

## When it can't

- **A side's code can't be read** (its file isn't in that version): the fold says so for that side; the rest of the rule shows.
- **A part is out of view in a tall frame:** pointing at the rule scrolls both frames to it.
- **Units differ, or a side isn't a number:** no bar; the two values.
- **A behaviour side that is unavailable:** its frame says why, as now.
- **At 390 px:** the two cards stay side by side, small enough to. The code is Before over After at every width, as a diff reads.

## How it is checked

- `change-pins`, with no browser: a label that matches, two candidates (no pin), a part on one side only (no pin), a link told by its words and kind, a redirect.
- `change-rules`: `code`, its lines and the value's place for a limit, a field and a link; `plain` false for a pattern.
- The viewer at 1440, 1000 and 390 px on the sample and the lab, with a rule of each kind and a behaviour example; `test/logic-view.test.mjs` updated, its views saved with `VIBEGARDEN_LOGIC_PREVIEW`.
- The lab's history grown from zero and timed before and after, since kept rules are read again.

## Left out

- **Pins for limits.** The code doesn't say which part a limit is about, and a pin there would be a guess.
- **A rule that is new or gone.** Pairing leaves them out today, and this doesn't change that.
- **Running a rule** to show what happens at the limit. That is a behaviour example's work, and the garden's browser [never clicks](../../AGENTS.md#rules).
