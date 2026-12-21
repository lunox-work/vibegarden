# A guard that draws the not-found page (21 December 2026)

A React Router app with Firebase keeps its signed-in pages behind a layout that renders the app's own 404 component while there is no user. A visitor is neither stopped at a sign-in nor sent anywhere: the page "failed" (Showed the app's not-found page), nothing asked the person, and Member read "nothing behind a check".

## Changed

- A visitor's failed picture that shows the app's not-found page keeps the screen it was shown (`screen`), and `shownNotFound` (`src/pictures.mjs`) says when it is a reason to look: a page the code declares, not a pattern page, not a way in.
- Such a page joins Member and keeps its ask (`homeJoin` in `src/garden.mjs`, `noneAsked`), and the browser's sign-in is judged by opening it: it must not show the not-found page again (`notFound` in the aim; `opensWith` waits up to 4 s for a guard that is still reading the session to give way).
- The matrix has a `notfound` gate (`supabase-local`, `own-cookie`, control): both cells were out on the commit before, are in now, the control is refused.

## Measured

- Matrix: 2 cells out to in, control refused, no false in.
- Corpus, 1 React Router × Firebase app: from "nothing behind a check" to Member in by the saved sign-in (browser, window, saved, signed out all pass). "Ran out" still fails on that app: its tokens are made to last three minutes, which Firebase's client renews at once (it renews with under five minutes left), the renewal is dropped, and the guard draws not-found. A copy of a real session, an hour long, doesn't meet this. A harness artifact, not changed.

## Left open

- A page that is really missing (a declared route whose page renders its not-found screen for everyone) now asks the person to sign in, and nothing it shows afterwards is judged in: a signed-in browser shows the same screen, so the sign-in is not taken. Costs a prompt on an app with a broken page, never a false sign-in.
