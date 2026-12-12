# The replay card as a tube map

Date: 2026-12-07
Status: built 2026-12-07

Since then: set aside on 2026-12-12 with the replay it sits in ([the stash](../../README.md)). `stash/src/viewer/tube.js` is the code.

Since then: the card is the medium size (208 px) at every width above a phone, so it shows two ways in, no **Leads to** or **Ways in** captions and no path under the open page's name, and says "3 more" and "2 more ways in" for what it leaves out; the layout for a card 250 px or wider never ran and was removed on 2026-12-11. The dot for the open page takes its route's colour and carries a **You are here** tag, the lines take route colours, and a long way in shows its earlier stops in batches (**View 3 more**, **View newer**).

In a replay the card at the bottom left shows the open page as a tube
station. Its ways in sit below it and the pages it leads to sit above.

## Behaviour

- The tree shrinks into a live miniature beside the playback controls and
  expands from that button on return. The map fades in and out separately.
- The open page (a test's page, for a test's replay) is the
  interchange in the middle, a large ring with its name in bold.
- Below it, the ways in. One line for each page the browser has gone from to
  this one (observed links), each run up from the root page, a terminus at
  the foot of the card, along the tree's way to that page. Ways that share
  pages share track: their lines run side by side and a shared station is a
  pill across them. The primary line is the way the replay walks, the tree's
  way, matching the selected path on the tree and the timeline. Up to three ways
  (two on a medium screen); more say "2 more ways in". Lanes keep the primary
  way in the middle and are no wider than a row allows, so every bend is 45°;
  a way that skips rows moves to its own lane between stations.
- Above it, where it leads: every page it links to, in a quieter line. The
  lines rise as a comb, each turning level and up again, and stop in a
  pyramid: the inner lines reach highest, each outer one a tier lower, so
  every name sits beside its line's end, outwards, over the shorter lines,
  and is never cut. The longest names take the places with most room. Only
  when the ways in would be squeezed are pages left out ("Leads to · 3
  more"; "3 more" on a medium screen). A page already shown below is not
  shown again above. A phone's card, with no names, keeps a plain fan of
  three.
- Stations as on a tube map: a stop on one line is a short tick in that
  line's colour, on the side of its name; a line's far end at the top is a
  bar across it; the open page, the root, a stop shared by several ways and a
  page never opened are rings. A station's shape morphs when its role changes.
- Small capitals say which way is which: **Leads to** at the top, **Ways in**
  at the foot ("Ways in · 2 more" when ways are left out). The open page has
  its path under its name, and the stop the replay is on is named in bold.
  Medium cards drop the captions and the path for room.
- The fan leaves the open page straight up, clear of its name, before it
  bends.
- A page reached only by its address (no link seen) is a dashed hop, like a
  line still being built. A page the browser never opened is a hollow, muted
  station.
- The map is of the page the replay is on. Stepping back along a page's way
  (the back button, ←, or an earlier page in the Pages list) moves the map
  back to that page, with its own ways in and where it leads; stepping on
  moves it forward again. An accent-coloured "you are here" dot sits on that page.
- Every station is a button: it opens that page's replay, even a page
  already on the replay being watched. When the open page
  changes, stations keep their element and slide to their new places, and
  hops shared by both maps reshape (CSS transitions on transform and `d`);
  new hops grow out from the open page, old ones fade.
- On a phone the card is too small for names: the map is drawn without them.
- Colours are theme tokens, so night mode blends the map with everything
  else. Reduced motion moves everything at once.

## Where it lives

- `src/viewer/tube.js`, after `replay.js`, lays out the ways in and out and
  draws their stations and hops into `<svg id="tube">`.
- `panels.js` measures the tree button for the transition. `viewer.css`
  styles the map in both themes and moves the tree to and from the button.

## Testing

- Browser checks cover the open page and its connected stations. Clicking a
  station opens that page and Back to the tree restores the full tree.
- By eye at 1440, 1000 and 390 px, day and night, and frames during a move.
