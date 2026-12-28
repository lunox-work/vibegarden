# Before and after, three ways

Status: built on 25 December 2026.

Since then (28 December 2026): in Morph a small place is pointed at on its way too, as on the pages: its line lights, and its glass has both pages in it, the second as far come as the page is. The page goes on turning meanwhile, but waits where the place itself goes somewhere.

Side by side shows both pages at under half their size, and the eye goes back and forth for a small difference. An eye beside the change's words opens a menu that now shows every page of the change in one of three ways, and is remembered in the browser (`vibegarden:compare`):

- **Side by side**, as before but with Before at the far left and After at the far right, as in the other two, and what a new person sees.
- **Slider**: one page over the other, with a divider. Here and in Morph the page is as wide as lets all of it be seen (at most 960 px, or the pane's width on a phone), in the middle of a ground of its own. Before is at its left and After at its right, so pulled left there is more of After. Anywhere on the page takes hold of it; from the keyboard the arrows move it by 2%, with Shift by 10%, and Home and End go to its ends. At each side of its handle stands how many changes are on that side, green where there are some (gone where the page's edge leaves it no room): a change is where the middle of its places is, on both pages together, so each is counted once and the two make them all.
- **Morph**: one page that turns into the other and back, resting on each. What is on one page alone fades in the middle of the way, so that nothing slides over it half seen. It has no play button: moved by hand it stops there, a press on the page sends it to the other one, where it stays, and choosing Morph again sets it going.

A page that came or went has nothing on its other side, and that is what it is compared with: an empty frame of the page's own shape, which says “Didn’t exist yet” or “No longer a page”. The Slider uncovers it, and in Morph the page goes into nothing or comes out of it, a little smaller as it fades.

There is nothing to choose where a side didn't open or nothing visible changed: those stand as they did.

## How

- The two frames are the same in all three. Over each other they share a grid cell (`viewer.css`), so nothing is loaded again. The code is `src/viewer/compare.js`.
- Morph rests on the real pages. On the way it is drawn on a canvas from a picture of each, asked for the first time a page in Morph comes into view (`moving` on the same request). The host has both already: the pictures its outlines are made from, and the parts of each page with which became which (`movesBetween`, `src/change-match.mjs`).
- A part that goes where the box round it takes it is left in that box's picture. Any other goes on its own, and its old place is filled with the ground round it. One whose size changed is stretched, or kept from an edge or its middle, by which its two pictures are the most alike: a card's border stretches, the words in a wider link don't.
- What is on one page alone fades. With no pictures to be had, the one page fades into the other.
- With reduced motion Morph doesn't play by itself, and a press goes over at once.

## Colours

Each change has a colour, on its line as a small outline and round its places. Colours come round again after eight: pointing at a line shows its places alone. Numbers beside them were tried and taken out: they were heavier than the words they stood by.
