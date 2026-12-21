# Run: does a signed-in page open from a recording? 2026-12-21

Status: measured on three stacks. A measurement beside the garden, in no product: nothing from it is a picture the garden keeps, nothing is marked observed, no journey's sign-in changes, and no step or setting is asked of anyone. It comes from a read of how another tool replays recorded sessions: it records cookies, storage and every request and response with a session, and answers the replay from the file, never the backend, so a page "signs itself in". Whether that holds here is what this measures, for the history's before and after only. Apps are described by stack alone. The tool is `npm run corpus -- signin <id…> --recording` (`test/corpus/recording.mjs`).

## What was run

On each stack with a stand-in that started and had a page behind a check:
1. The made-up person signs in (the corpus's own harness, as in [the small loop](2026-12-21-small-signin-loop.md)); their storage state is taken.
2. The first page behind a check that opens with it live is opened once while a context records every response (Playwright's `routeFromHAR`, updating, with every renewal dropped).
3. The same page opens in fresh contexts holding the same storage state, **every request answered from the recording and any unmatched one aborted and counted**: straight away, and with the clock two hours on (the access token past its end). Each with the whole state and with no refresh token anywhere (`withoutRefresh`; the recording's refresh fields, renewals, a session's `Set-Cookie` and the `authorization`, `apikey` and `cookie` request headers taken out).
4. Judged by the pictures' own rule (`stoppedOn`, as `opensWith` does): in, or out and why.

## Result

| Stack | Page live | Recording, straight away | Recording, token past its end | No refresh token, straight away | No refresh token, past its end |
|---|---|---|---|---|---|
| Vite × Supabase | in | **in**, 0 unmatched | out: "still waiting" | **in**, 0 unmatched | out: "still waiting" |
| Next.js × Supabase | in | **in**, 1 unmatched (a read with a query not in the recording) | out: "still waiting" | **in** | out: sent to `/` |
| Next.js × Firebase (the admin area) | in | out: "Loading…", 0 unmatched | out: "Loading…" | out: "Loading…" | out: "Loading…" |

- **Straight away, a recording is enough on the two Supabase stacks.** The page opens with no backend, no demo login, no private copy. With the recording's refresh fields, renewals and request headers that carry the access token taken out it opens the same, since matching never reads them (4 headers on the Vite app, 28 on the Next.js one).
- **Once the access token has run out it never opens.** The library's own expiry check, in the browser, asks to renew before any request for data. That renewal isn't in the recording (it was dropped when recording), so it is the one unmatched request (`/auth/v1/token`) and the page waits; with no refresh token the library has nothing to renew with, and the page waits, or sends the person to `/login`. So all answers being on file doesn't help: a recording is good only while the session it was made with is. Without a recording the same copy is out too (Supabase: asks to sign in or waits).
- **Firebase differs live:** two hours on, with its renewal dropped, the page stays in with the expired token (the client keeps going until a request is refused). In a recording it is out from the start with nothing unmatched; the cause wasn't found (the only console error is the dev server's reload socket, which no recording holds).
- **What the Next.js page proves is limited.** Its document and chunks come from the recording, so the server's own check (middleware, a server component's fetch) ran when it was recorded and never in the replay. A page whose server checks the session is "in" from a recording only as the HTML the server once gave; there is no way to tell from this whether it would be turned away. Going to another page, which needs the server, is unmatched.

## B. What a recording carries, and what it must drop

By method, endpoint (ids and tokens put as words) and field name; no value is in the record.

| Stack | Carried |
|---|---|
| Vite × Supabase | each read to the data API: request headers `authorization` (the access token) and `apikey`; the dev server's reload socket: query `token` |
| Next.js × Supabase | the same on every read and write to the data API (`GET` and `POST`, 28 entries); the realtime socket: query `apikey` |
| Next.js × Firebase | `POST accounts:lookup`: request body `idToken` (the access token) |

- **The sign-in's own token endpoint is never in the recording** when every renewal is dropped while recording (`dropRenewals`): the refresh token travels only there (Supabase's `/auth/v1/token`, Firebase's `securetoken`), and sets nothing else. In these runs 0 renewals, refresh fields or session cookies were in a recording: nothing to blank. The tool does so all the same (`strippedRecording`), and a unit check holds it to that.
- **To drop:** a renewal's own entry; any JSON body field named like a refresh token, emptied; a session's `Set-Cookie`; the `authorization`, `apikey` and `cookie` request headers. The page still opens without them on both Supabase stacks. **Not droppable:** a request body that holds the access token and is part of matching (Firebase's `accounts:lookup`), where the recording would no longer match; there the recording holds an access token that runs out in an hour.
- **No renewal left the browser while recording:** every context dropped them first (1 dropped in the one run where the library tried, the Firebase page two hours on); the stand-in heard no renewal from the garden's browser or server (0 and 0). In a replay the library's renewal is a request with no answer on file and is aborted, never sent.
- **Files:** a folder of mode 0700, its files 0600, removed afterwards; the record and the log hold names only.

## C. Matching

- **Playwright's HAR matches by method, address and body, not by order.** The same read asked more than once in one load got the same answer every time (10 to 18 `GET`s of one table, 2 of others): no request repeated with a different answer in these runs, so the Nth-answer order wasn't needed.
- **The query matters, and the path alone isn't enough.** One table is read with two different queries in one load (`select`, `order`, `status`, `user_id`); matching by method and path alone would give one answer to both. The one request unmatched in the Next.js replay is a read whose query wasn't the recorded one.
- **Paths that hold an id or a token:** none in the Supabase data API's paths (ids are in the query: `user_id`); the Next.js dev server's own `POST /{id}` (a server action's id); Firebase's none.

## Not tried

- Auth.js and Better Auth (a provider's button alone on the apps tried: no made-up person can sign in), Clerk (no key that loads), the other Firebase apps (no form or no start).
- The sign-in matrix's cells, which hold a page whole.
- Waiting for a token to run out in real time: the clock was moved two hours on, which moves the library's own check and the page's, not the server's.
- WebSockets and long-poll channels (realtime, the dev server's reload): a HAR doesn't hold them; the Firebase page may wait on one.
- A server-rendered page's own checks, as above; and order-based matching, which Playwright's HAR doesn't do.
