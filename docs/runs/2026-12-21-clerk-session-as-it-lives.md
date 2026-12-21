# Clerk's session, as it lives (21 December 2026)

Clerk's development session is a JWT of about a minute in `__session`, made anew every 50 s or so by clerk-js in the person's open tab. The garden's copy has no refresh token and cannot make it anew, so the copy only holds while the person's tab keeps handing over a newer one. No real Clerk account was used: the matrix has a stand-in with that shape (`clerk-live`: a 60 s JWT, made anew every 15 s by the app's own tab), and a measure that holds the copy for 150 s after it is taken.

## Measured, before any change

- Person's tab open: the copy was taken 12 times in 150 s, and after the hold the garden's copy opened a page (its session had 57 s left). Nothing to fix: the hand-over each time the session changes already keeps up.
- Person's tabs closed: after 150 s the copy had ended 101 s earlier, and the garden still said the sign-in was `ok`. A control that must be refused (`control-ended/clerk-live`) went **FALSE IN**: the journey claimed a sign-in that could no longer open any page, until the next picture failed.

## Changed

- `copyEnds` (`src/no-refresh.mjs`) reads Clerk's `__session` (and `__session_<instance>`) JWT's end. It is shifted by `DUE_MS` so a copy falls due at its end, not 90 s before it; otherwise every copy of a minute-long session would be due the moment it was taken.
- Result: the live cell stays in (12 takes, copy opens a page after the hold); the closed cell now says the sign-in is `out` (the copy ran out) and the control is refused, 0 FALSE IN.
- Unit check in `test/no-refresh.test.mjs`: a minute-long session is not due when fresh, due once past its end; another cookie's JWT says nothing.

## Left open

- A real Clerk instance wasn't used: its refresh cadence (about 50 s) and its handshake on a missing `__session` were not measured. The made-up one is what a copy looks like, not how Clerk answers a stale one.
- Auth.js's session cookie is an encrypted JWE: its end can't be read, so a copy of it never says it ran out (a longer session, 30 days by default, makes it matter less).
