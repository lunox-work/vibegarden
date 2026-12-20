# Fewer clicks: sign-in from the app's pages, any account, no prompt, a better window, lighter pictures

Status: built 14 December 2026, released in 0.6.0: all five parts. The trip in the same tab through the bubble, from the sign-in tape spec, is still not built.

Since then (19 December 2026, [a sign-in that holds](2026-12-18-sign-in-that-holds-design.md#e3-honest-about-a-sign-in-that-ended), E3): a page that shows only a wait opens nothing for the check ("was still loading"), and an offer saying this browser's sign-in ended (`ended`) lets the copy taken from it go.

Since then (18 December 2026, [a sign-in that holds](2026-12-18-sign-in-that-holds-design.md), part A): a copy handed over is judged by the pictures' own rule for what stands in a page's place, and by the screen a visitor was shown there (`borrowAim`'s `seen`).

The aim: setting up and signing in take one step where they can't take none, and the garden grows faster on less.

## 1. The bubble hands this browser's sign-in over

Before, this browser's sign-in was taken only by the garden's own page at the app's address (`src/viewer/borrow.js`), so a person had to open the garden first. The person is already signed in on the app's own pages, where the bubble is (`src/viewer/bubble.js`, put there by the Vite plugin). The bubble and the app are one origin, so the bubble can read what the app keeps for its session, as the garden's page does.

- `status.json` carries `take: { url, header, token }` beside `signin` when a sign-in is wanted (`garden.borrowAim()` is not null), taking is on, and the host is not a builder's preview. A page on another site can't read `status.json` (no CORS), and the Host check keeps out DNS rebinding, so the token is as safe there as it is in the garden's HTML. It is never put into `bubble.js`: a script can be loaded by any site.
- The bubble offers the app's localStorage and readable cookie names to `/vibegarden/signin/take` exactly as the garden's page does: when it loads, when a session-like key changes in another tab, and when the tab comes back after 15 s. While the garden is still growing and has nothing to judge a sign-in by yet, it asks `status.json` again every 4 s, 30 times at most, while the tab is visible.
- It does this even when the bubble is hidden in the tab. It never does it in a browser driven by automation, inside the garden's live frame (`__vibegardenFrame`, which holds the copy itself), or in any frame that isn't the top window.
- Nothing is said. The tape goes and the pages come into leaf, as with the garden's page.

## 2. Another account can use this browser's sign-in

The browser holds one session, and the garden can't tell whose it is. With no click, the garden still takes it for the first signed-in user alone. For any other signed-in user (Admin), the journey's tape shows **Use this browser’s sign-in** beside **Sign in** in a live garden at the app's address. It is taken for that user only when a browser holding it opens one of that user's pages: its area's pages first (pages not on the first user's tree), the ones nearest Home first, never a pattern page or a sign-in page. Once taken, that user's copy follows the browser's changes with no click, as the first user's does. A refusal says "This browser’s sign-in doesn’t open Admin’s pages."

`POST /vibegarden/signin/take` takes `who`. With no `who`, it means the first signed-in user. Any other name needs `use: true`, or a copy already taken for that user.

## 3. `init` asks nothing

Built (2026-12-14).

`vibegarden init` says what it will install and change, then does it. It no longer waits for Enter, at a terminal or not. Running `init` is the person's go-ahead. `--yes` is still accepted, and changes nothing.

## 4. The Chrome window

Built (2026-12-14): the profile is `~/.vibegarden/.sessions/.chrome/<repo>` (`profileDir` in `src/signin.mjs`), outside the folder the garden reads sign-ins from; **Cancel** is `POST /vibegarden/mend/cancel`.

- It comes to the front when it opens.
- While it waits, the card and the tape show **Cancel**. Cancel closes the window and clears the line.
- It keeps a profile of its own per app, kept privately beside the saved sign-ins. A sign-in provider remembered there (Google, GitHub) is one click the next time. The app's own cookies and storage are cleared each time the window opens, so a sign-in is always the person's choice now and never a stale one, and **Sign in as someone else** means what it says. If the profile is in use by another window, the window opens without it.

## 5. Lighter, faster pictures

Built (2026-12-14): JPEG at quality 80 (a text-heavy page reads the same as its PNG at full size); each picture's parts in `shots/<picture>.parts.json`, named by `evidence.parts` and fetched by `fetchParts` in `src/viewer/notes.js`, read back into a saved file by `withParts`, and moved out of an older `pictures.json` by `readPictures`; the wait is `watchQuiet` in `src/screen.mjs` (300 ms of quiet, an event stream or websocket never counted, 2 s at most). Measured on the lab's app, its 21 Visitor pages, three passes each, before and after: a picture 208 KB on average, now 84 KB (3.9 MB a pass, now 1.6 MB); a page 830 ms from its tab to its picture, now 645 ms; the whole pass 5.2 s, now 4.1 s; the graph a live snapshot carries 187 KB, now 65 KB; `pictures.json` for those pages 168 KB, now 22 KB. Every page's status, heading, text and links came out the same. The five apps (`npm run test:apps`) kept every tree and every opened, pending, fallen and potted page; their whole runs took 96 s, against 104 s before (most of a run is installing, starting and signing in), and their 90 plain pictures stayed about 11 KB each, flat colour a PNG already keeps small.

- Pictures are JPEG at a quality that reads as the PNG did, a fraction of the size. Older PNG pictures still show.
- Each picture's parts (`elements`, for **Edit page**) leave the live snapshots. They are fetched when a page's point mode opens. A saved file still carries them.
- The wait after a page loads ends when the page goes quiet: no requests in flight and nothing changing on screen for a short spell, with the same 2 s limit. A page that keeps a connection open no longer waits the whole 2 s.

The trees and the pictured or pending pages of the five apps (`npm run test:apps`) must not change.
