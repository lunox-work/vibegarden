# The garden pictures each page at desktop only

Status: built 12 December 2026, released in 0.6.0.

The second of three parts after the [live frame](2026-12-12-live-frame-design.md). The third moves **Edit page** into the frame.

## Why

The live frame shows a page at tablet and phone widths as the app itself lays it out, so the pictures at those sizes no longer earn their cost: a second pass over every page, 13.3 of the 33 s of the lab's last cold start.

## What it does

The garden's browser pictures each page once, at 1280 × 800. That picture stays for what has no running app behind it: the tree's hover, an open page while the frame loads or when it never starts, and a saved file. **Tablet** and **Phone** show the live frame; without one, the page says "Start your app to see it at tablet and phone sizes."

## Decisions

- **No second pass.** `takePictures` takes the desktop picture and its parts and stops; the stage "Taking pictures at tablet and phone sizes…" and the Dev panel's "Pictures at tablet and phone sizes" step are gone. `src/profiles.mjs`, which opened a page again at each size, is removed; git history keeps it.
- **Older pictures stay until replaced.** A `pictures.json` from before keeps its tablet and phone pictures; they show at their size when there is no frame, and go when the page is pictured again (`dropShots`).
- **The size icons** show whenever the frame can show, or a page has a stored tablet or phone picture. A page with only its desktop picture and no frame has no sizes to pick.
- **Edit page** keeps to the pictures there are: at tablet or phone it shows only over an older picture at that size with its parts.

## Words

"Start your app to see it at tablet and phone sizes." replaces "No tablet picture from this run." and the per-size reasons, which only an older picture can still carry.
