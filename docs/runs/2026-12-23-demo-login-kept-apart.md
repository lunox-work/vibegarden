# Run: a demo login the app's server is told nothing of, 2026-12-23

Status: done, on small apps on a Mac. Not yet seen in a builder's own preview.

## Why

About 9 in 10 new Lovable projects are on TanStack Start, and a builder's preview took no demo login there: on [21 December](2026-12-21-lovable-twenty.md) one such app's own server had passed the made-up token on to its backend 66 times (all refused).

## What sent it

Reproduced on a small server, and then on a TanStack Start app (1.170) in the shape Lovable writes: a guard in the browser, a server function given the person's token, and one that reads the session's cookie.

- **The made-up cookie went with every request to the app's own server**, those for data too. The code that took it off a request never worked by itself: Playwright's `fallback` ignores a changed `Cookie` header, and its `fetch` adds the browser's cookies back where there is none.
- A token the page put in an address, a header with a name of its own, a picture's address or a socket's reached that server as well.
- So this was so in every preview that took a demo login, on Vite apps drawn in the browser too, where a dev server that passes `/api` on would pass the cookie on with it.

Now the made-up cookies are in the page alone (`src/demo/apart.mjs`), so there is nothing to take off, and whatever else holds the token goes without it or isn't sent.

## What was seen

The TanStack Start app, as Member, against a backend that knows nobody:

| | Before | After |
|---|---|---|
| Signed-in pages opened in a preview | none tried | 3 of 3, no click |
| The same pages with the garden beside the app | 3 of 3 | 3 of 3 |
| Requests to the backend with the made-up session, garden beside the app | 2 | 0 |
| The same, in a preview | none tried | 0 |

In the plugin's preview mode, inside that app's dev server with two commits, the change to the signed-in dashboard was listed with its picture, before and after ready within 50 s of the server's start, and the backend heard 6 reads, none with the made-up session.

The demo suite, `npm run test:demo`, has this app now. All 25 of its apps opened as they should: the 24 drawn in the browser, which are kept apart too, each by its first ways and none sending its backend a write or the made-up session.

## Left open

- A real Lovable preview, with a build of this installed by commit as in the earlier runs. Its sandbox runs these apps on a server of its own.
- A page the app's own server keeps for a signed-in user ([known issues](../known-issues.md)).
