# Auth.js's session, as it lives (21 December 2026)

Auth.js keeps its session in an HttpOnly cookie that no script reads, and its library makes the cookie anew when it is used (its `updateAge`). The garden learns of a changed HttpOnly cookie only from the cookies the person's browser sends it (`heard` in `src/host/take.mjs`). Measured with a stand-in in the sign-in matrix (`authjs-live`: a cookie of 90 s with a Max-Age, made anew every 15 s by the person's open tab), held 150 s after it is taken.

## Found

- **The garden as a proxy in front of the app (`startProxy`) never heard a cookie change.** `fromPerson` compared the request's origin with the app's address, and in front of the app the person's browser is on the proxy's own origin. One take, then the copy stood still: after the hold the copy didn't open a page and the sign-in still read `ok`. Any app whose session is an HttpOnly cookie that is made anew (a short JWT in a cookie, Auth.js's update) was held for as long as the first copy lived.
- The expiry a cookie has (Max-Age) is not in the Cookie header a request carries, so a copy taken that way has no end the garden can read. Only a copy taken with its attributes (the window's, Playwright's state) does.

## Changed

- `createHost`/`createTake` take `fronts` (set by `startProxy`): the request's own origin is the app's, for what is heard. Beside the app, on a port of its own, nothing changes (still not heard, as `test/heard.test.mjs` says).
- `copyEnds` reads the end of Auth.js's and Better Auth's session cookie from the cookie's own expiry where the state has one (the window's copy: 30 days and 7 days by default), so such a copy says it ran out at its end.
- Matrix: `authjs-live/redirect` was out on the commit before (the copy didn't open a page after the hold), now in. 22 other cells over the HttpOnly, Auth.js, Better Auth cells and every control: all as before (in, controls refused, 0 FALSE IN).

## Left open

- A copy taken from the Cookie header alone (HttpOnly, no window) still has no end the garden can read, so with the person's tabs closed it goes on saying `ok` until a picture fails, as Clerk's did before it. In front of the app the proxy sees the app's `Set-Cookie`, which would give it; not done.
- Not measured against a real Auth.js app.
