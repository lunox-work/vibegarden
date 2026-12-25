# A page opens as the live app, in a frame

Status: built 12 December 2026, released in 0.6.0.

Since then (18 December 2026, [a sign-in that holds](2026-12-18-sign-in-that-holds-design.md), D1): a sign-in kept in IndexedDB (Firebase) is used in the frame too. `frame-seed.js` stops the page where it stands, writes the saved databases, and loads it again, so the app's scripts never run without them; no journey shows its picture for want of IndexedDB.

Since then: `frame-seed.js` posts `started` once the page has loaded and drawn (2.5 s after its HTML at the latest), not as soon as its scripts ran ([growing tree](2026-12-12-growing-tree-design.md)). The second part is built ([desktop pictures](2026-12-12-desktop-pictures-design.md)): the garden no longer takes tablet and phone pictures, and those sizes say "Start your app to see it at tablet and phone sizes." without a frame.

Since then: a saved sign-in's cookies go to the app with the frame's first request and are set on any first answer, a redirect's too, not on the first HTML page alone, and one the app renews is written back ([lunox tab](2026-12-17-lunox-tab-design.md)).

Since then: the third part is built ([Edit page on the live page](2026-12-12-live-edit-page-design.md)): **Edit page** holds the frame still and points at the parts the running app shows, at every size; the picture and its parts are its fallback.

Since then: the frame is no longer shrunk to fit. It is laid out at the room there is, never wider: Desktop fills the frame, and Tablet and Phone keep their width while it fits and fill the frame when not, so a narrow window shows the app's own narrow layout instead of its desktop one made small.

Since then: a journey whose sign-in is a copy of the person's own browser's ([sign-in tape](2026-12-13-sign-in-tape-design.md)) is seeded again whenever the copy changes, writes nothing back, and never renews: `frame-seed.js` fails a refresh grant as if offline, so the person's session is theirs alone to renew.

Since then (17 December 2026): the frame no longer goes at 5 s, which dropped a page on a first compile. At 5 s the picture is the page again, and the frame keeps loading out of sight (`live-late`). It comes on if its page says it started, and goes 5 s after its page came without saying so (an error page, a browser that can't reach `*.localhost`), or at 60 s.

Since then (25 December 2026): the picture no longer shows first. It is at another scale and may be in the app's other theme, so it only flashed before an app that comes in half a second. An opened page shows nothing for up to 0.9 s, or 1.5 s from the moment the app's page says it is on its way (`coming`), and then its picture until the app is in. The page before it stays on screen meanwhile and the two cross-fade (`showFrame` in `page.js`); going back to the tree lets go of the app once the page has faded. `started` waits for something on the page, its fonts and 60 ms without a change, a second after it loaded at the latest. The host's answer is kept for the tab, so a refresh asks for the app at once.

Since then (14 December 2026): there is no Sitemap panel. The tree is the sitemap, its pages buttons and found by search, and a journey is picked by its tree in the garden and named in the trail of where you are.

This is the first of three parts. The second drops the tablet and phone pictures, which the frame makes unnecessary, and keeps the desktop picture as the fallback. The third moves **Edit page** into the frame, so a person points at parts of the real page instead of a picture's saved map. Each gets its own spec once this one is built.

## Why

A page in the garden is a picture: the first screen at 1280 px, and again at 768 and 390 px, taken by a browser in the background. A picture doesn't scroll past the first screen, nothing in it can be clicked, and every size costs another pass (tablet and phone took 13.3 of the 33 s of the lab's last cold start). The app is already running whenever the garden is live, so the garden can show the app itself.

## What it does

Opening a page in a live garden whose app answers shows the running app in a frame, where the picture was. It is signed in as the journey picked under **Who**: Visitor is signed out, Member uses the sign-in `vibegarden signin member` saved. **Desktop**, **Tablet** and **Phone** lay the frame out at 1280, 768 or 390 CSS px, so the app's own breakpoints and its JavaScript decide what shows. It scrolls, and links, forms and buttons work as they do in the app. A code change reloads it through the app's own HMR.

The picture stays underneath until the app in the frame has started, then the frame fades in over it. Without a running app, in a saved file, in a builder's preview, or for a journey whose sign-in the frame can't use, the page shows its picture, as before.

## Decisions

- **A host name per journey.** The frame can't share the garden's address: it would carry the person's own sign-in whatever **Who** says. Cookies belong to a host name, not a port, so another port on `localhost` isn't enough either. A *frame proxy* listens on its own port and gives each journey a host name under `.localhost`, which Chrome sends to this machine: `guest.localhost:<port>`, `member.localhost:<port>`. Each has its own cookies and storage, so Visitor is signed out and nothing reaches the person's own session.
- **The frame proxy** (`src/host/frame.mjs`, `createFrameProxy({ target, repo, roles })`) listens on `127.0.0.1` only, on a free port, started by the live host at the first `GET /vibegarden/frame` (which answers `{ port }`) and stopped with it. It answers only a `Host` of `<journey>.localhost:<port>` for a journey the garden knows, and gives anything else a 421, so another site can't reach it through DNS rebinding. Every request goes to the app's dev server with `Host` set to the app's own; HMR websockets go through as in `src/host/proxy.mjs`, whose forwarding the two share. A `Location` that names the app's address is rewritten to the journey's, and `Domain=` is dropped from `Set-Cookie`, so a redirect or a cookie stays on the journey's host.
- **Sign-in seeding.** A journey's saved sign-in is the Playwright storage state in `~/.vibegarden/.sessions/<repo>/<name>.json`. On the journey's first page the proxy sets its cookies with `Set-Cookie`, and a small script (`src/frame-seed.js`) put first in the page's `<head>` copies its localStorage, where Supabase keeps its session, before the app's own code runs. It seeds once per frame host; after that the frame's storage is its own.
- **One sign-in, kept in step.** Supabase rotates its refresh token on every refresh, and reusing an old one can revoke the whole session. A frame that refreshes would leave the saved file's token stale, and the next picture pass would revoke both. So `frame-seed.js` reports each change to a seeded key to `POST /__vibegarden/seed` on the frame's own host, and the proxy writes it into the session file (`updateSaved` in `src/signin.mjs`, atomically, that origin's entries only).
- **Sign-ins it can't use.** A sign-in kept in IndexedDB (Firebase) can't be put in place before the app starts, so that journey shows its picture, with "Member's sign-in can't be used in a live frame, so this is its picture." A sign-in by redirect (OAuth) can't finish inside a frame; the frame uses the saved one and never signs in itself.
- **Saves go through.** It is the person's own app, and Lovable apps usually point at their hosted Supabase even in development, so a click can change real data. The frame says so: "This is your app, live: what you do here saves.", over its foot for six seconds once the app has started (it would cover a phone layout's bottom bar for good), then as the **Live** marker's tooltip. Nothing is blocked: a partial guard would only make forms look broken.
- **Which pages.** Any page with a concrete address, pending ones included. A pattern page (`/projects/:id`) uses the address its picture used; without one it keeps its empty frame.
- **A view, not evidence.** The frame never changes a page's status, its Details or a count. A page found in the code and never opened can show live and still read Pending, since the browser that takes pictures never saw it. Nothing seen in the frame is stored.
- **Sizes.** The frame is laid out at the size's width and the screen's height divided by the same scale, then shrunk with a CSS transform to fit the screen, as the picture is. The size icons show whenever the frame does. During this part, the tablet and phone pictures stay as they are for the fallback.
- **The address bar follows the frame.** `frame-seed.js` posts each change of address to the garden, which takes messages only from the frame's own origin and updates the bar. Choosing the page in the tree again brings the frame back to it.
- **Shown once the app says so.** A cross-origin frame's `load` event fires for an error page too, so the frame fades in only when `frame-seed.js` posts that the app's page has started. Without that within 5 s (the frame proxy unreachable, a browser that doesn't send `*.localhost` here, a page that fails), the picture stays and the frame is removed.
- **Live marker.** A small **Live** at the left of the address bar, in ink or blue: green, red and the pale pending stay with results.
- **Edit page.** During this part, pressing it switches the screen to the picture and its parts map, as today.
- **Safe from the garden.** The frame is on another host name, so it can read neither the garden's storage nor its dev token. The garden draws it as an ordinary `<iframe>`: the app needs its scripts.
- **Every live host.** The frame proxy starts from `src/host/core.mjs`, which the Vite plugin, the bare proxy and the Next route share. The target is the address the pictures use: the Vite dev server's own port, the proxy's target, or for Next.js the address its first garden request came in on.

## Words

New rows for the table in `AGENTS.md`: **Live**; "This is your app, live: what you do here saves."; "Member's sign-in can't be used in a live frame, so this is its picture." (the journey named as the picker names it).

## Built from

- `src/host/frame.mjs` (new): the frame proxy.
- `src/frame-seed.js` (new): the script put into the app's pages. It runs in the app, so it is served as text and is not a viewer part.
- `src/signin.mjs`: `updateSaved(repo, name, origin, entries)`.
- `src/host/core.mjs`: `GET /vibegarden/frame`, starting and stopping the frame proxy.
- `src/host/proxy.mjs`: its websocket forwarding, shared with the frame proxy.
- `src/viewer/frame.js` (new part, after `page.js` in `PARTS`): building, sizing and fading in the frame, the fallback, the address messages. `frameFor` in `page.js` asks it first.

## Tests

- `test/frame.test.mjs`, against a local HTTP and websocket server: requests go through with the app's `Host`; `Location` and `Set-Cookie` are rewritten; cookies are seeded on the first page only; the script goes into HTML responses only; an unknown host gets a 421; websockets go through; the write-back changes that origin's entries in the session file and nothing else.
- A browser test with a fixture app that signs in through localStorage: Visitor's frame shows the signed-out page and Member's the signed-in one; **Tablet** makes the frame 768 px wide; with the app stopped the page shows its picture; a link clicked in the frame changes the address bar.
- By eye at 1440, 1000 and 390 px in the lab, as Visitor, and as Member after `vibegarden signin member`.

## Left out

- **Edit page** in the frame (the third part) and dropping the tablet and phone pictures (the second).
- Live frames for tests.
- Safari, if it doesn't send `*.localhost` to this machine: there the page shows its picture, since the frame never says it started.
