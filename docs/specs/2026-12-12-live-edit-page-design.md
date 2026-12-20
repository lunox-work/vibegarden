# Edit page on the live page

Status: built 12 December 2026, released in 0.6.0.

The third of three parts after the [live frame](2026-12-12-live-frame-design.md) and [desktop pictures](2026-12-12-desktop-pictures-design.md). Point and ask itself is [its own design](2026-12-10-point-and-ask-design.md); this moves it from a picture onto the running app.

## Why

An open page is the live app now, and tablet and phone are no longer pictured, so **Edit page** over a picture can't reach those sizes, and at desktop it points at a picture that may be older than the page it sits under.

## What it does

Pressing **Edit page** over a live page holds the frame still and reads the parts on screen, as a picture's parts were read when it was taken. The pointer outlines and names the smallest part under it, a click pins a numbered note, and the notes strip turns the notes into one request, as before, at Desktop, Tablet and Phone alike. Turning it off lets the app run again; to note something further down, turn it off, scroll, and turn it on again.

## Decisions

- **Freeze, then point.** A transparent layer covers the frame while Edit page is on, so the app can't be clicked or scrolled, and the parts read when it began stay true to what is under the pointer. The existing notes overlay (outlines, numbered markers, note cards, **Wider part**) draws on that layer, placed over the frame as it is laid out and scaled.
- **Read in the frame, placed in code by the host.** `collectParts` (`src/elements.mjs`, the same collector the picture browser runs) is put into every frame page with `frame-seed.js`. The garden asks the frame for its parts with a message to the frame's origin; the frame answers with what is on screen. The garden sends that to `POST /vibegarden/parts`, which maps each place through the app's source maps as a picture's parts are (`resolveParts`, sharing `mapStackSources` with `recordElements`) and makes paths relative to the app. It fetches a module only from the app's own address: a place in the frame (`<journey>.localhost:<port>`) is read at the app's, and any other address is dropped. It takes JSON only, so a page on another site can't send it a request without asking first, and it answers only on this machine like the rest of `/vibegarden`.
- **Notes.** A note picked on the live page keeps a copy of its part and the time it was made (`live`), in place of a picture file. Its marker shows over the same page at the same size while Edit page is on. Notes picked on pictures work as before.
- **The request.** "Each note points at one part of a page, picked on the live page on 12 Dec." when every note is live; "…picked on a picture taken on 8 Dec or on the live page." when they are mixed. A live note has no "Picture:" line.
- **Falling back.** While the frame hasn't started, when it never does, or when it doesn't answer for its parts within 3 s, Edit page uses the desktop picture and its parts, as before. The Edit page button shows over a live page and over a picture at the chosen size.

## Words

New in the notes request row of the table in `AGENTS.md`: "picked on the live page on 12 Dec", "picked on a picture taken on 8 Dec or on the live page".

## Built from

- `src/elements.mjs`: `collectParts` exported; source maps fetched through a function given to `mapStackSources`; `resolveParts(raw, root, get)`.
- `src/host/frame.mjs`, `src/frame-seed.js`: the collector in every frame page, and its answer to the garden's `parts` message.
- `src/host/core.mjs`: `POST /vibegarden/parts`.
- `src/viewer/frame.js`: asking for the parts, the layer over the frame. `src/viewer/notes.js`: a view is a picture or the live frame.
- `src/notes.mjs`: `live` in `cleanNote`, the wording in `notesPrompt`.

## Tests

- `test/frame.test.mjs`: the endpoint maps a part through a source map served by the app, reads a frame address at the app's, drops any other address, and refuses anything but JSON.
- `test/notes.test.mjs`: the request's wording for live, picture and mixed notes.
- `test/live-frame.test.mjs`: in a real browser, Edit page on a live page outlines a button, a click pins a note, the request names the button, and turning Edit page off lets the app be clicked again.
