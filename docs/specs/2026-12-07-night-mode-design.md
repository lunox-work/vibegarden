# Night mode

Date: 2026-12-07
Status: built 7 December 2026, released in 0.1.0.

Since then: the accent is indigo by day and a pale indigo at night, not gold. The Traffic overlay and the tube map's route colours switch with the theme without blending.

Since then (12 December 2026): leaves and the tube map were set aside ([the stash](../../stash/README.md)); the leaf greens, the broken red and the pale pending stay in the palette (`src/viewer/theme.js`) for when they come back.

Since then (25 December 2026): a switch no longer blends the colours. Halfway, words and their ground met in one grey, and the canvas, the panels and the icons each got there at their own time. Everything takes its new colour in one step, and the page as it is opens out from the button over the page as it was (a view transition, 0.5 s; at once with reduced motion). No colour is registered with `@property`.

A second look for the viewer, the same garden at night, with a toggle that
blends every colour from one to the other.

## Behaviour

- A sun/moon button at the right end of the summary footer, labelled
  "Night mode", pressed when night is on. Its tooltip says what a click does:
  "Switch to night" or "Switch to day".
- The first visit follows `prefers-color-scheme`. Flipping the toggle stores
  `vibegarden:theme` (`day` or `night`) in localStorage, for every report in
  this browser, and that choice wins from then on. Until then a change in the
  system setting is followed live.
- The theme is set on `<html data-theme>` by a tiny script before the
  stylesheet, so a dark-system visitor never sees a light first frame.
- A switch blends every colour over 0.5 s with one easing, panels and canvas
  together, while the tree keeps moving. Reduced motion switches at once.

## Colours

- CSS: every colour in `viewer.css` is a custom property. The theme colours
  are registered with `@property` (`<color>`), so `:root` can transition
  them; `[data-theme=night]` gives their night values. Alpha variants are
  `color-mix(in srgb, var(--x) N%, transparent)` of one token. The two inline
  SVG icons swap to a night copy (a data URI cannot take a variable).
- Canvas: `theme.js` holds one table of named colours, each `[day, night]`.
  Drawing code asks `col(name, alpha)`, which blends the pair at the current
  point of the switch; `nightK` runs 0 (day) to 1 (night). Wood colours are
  worked out when drawn, not when the model is built: a segment's `colour` is
  a getter, and its shading gradient is rebuilt when the palette moves.
- Day values are exactly the colours the viewer had before: light mode does
  not change.
- Night garden: deep green-black ground and paper, panels a step lighter;
  wood a cool grey-brown with a pale moonlit rim; leaves keep their three
  looks, brighter (sap green, coral red, pale blade with a light dashed
  edge). Gold stays warm. Dry (pending) wood sinks towards the ground, as it
  sinks towards the paper by day.

## Where it lives

- `src/viewer/theme.js`, after `core.js`: the palette, the blend, the
  button, storage and system following.
- The before-paint script in `index.html`.
- Literal colours replaced by `col()` in `draw-tree.js`, `leaves.js`,
  `sections.js`, `cross-section.js` and `model.js`.

## Testing

- Unit: every palette entry has a day and a night colour that parse.
- Browser: the toggle flips `data-theme` and `aria-pressed`, the choice
  survives a reload, the system setting is followed until a choice is made
  (`emulateMedia`), and a canvas pixel mid-switch sits between its day and
  night colours. No console errors.
- By eye at 1440, 1000 and 390 px in both looks, frames during a switch, and
  real hovers and dropdowns at night.
