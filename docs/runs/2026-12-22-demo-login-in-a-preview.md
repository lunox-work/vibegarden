# Run: a demo login in a builder's preview, 2026-12-22

Status: done, on small apps on a Mac. Not yet seen in a builder's own preview.

## Why this one

Of the ways to get in with nobody signing in, the demo login on a Vite app drawn in the browser is the one measured as reliable: 5 of 5 such Lovable apps on [21 December](2026-12-21-lovable-twenty.md). It was off in every preview, where about 4 in 10 Lovable projects have a sign-in and a third of all are on TanStack instead.

## What was run

The Vite plugin in preview mode (`vibegarden({ preview: true })`) on five of the demo suite's small apps, each against a backend that knows nobody, before and after the change: three on Supabase (a profile, a roles table, a Zustand store), one on Firebase, one on a server session. Then one of them with a two-commit history that changes a page behind the sign-in.

| | Before | After |
|---|---|---|
| Signed-in users whose pages are pictured | 0 of 11 | 11 of 11, every page tried |
| Writes the backend heard | 0 | 0 |
| Requests with the made-up token | 0 | 0 |
| Garden at rest | 11 to 14 s | 17 to 23 s |
| The changed page behind the sign-in, before and after | none | ready for both users, at 19 s |

## What else it found

- **A signed-in user's history was never made beforehand, in any garden.** The comparisons are asked for once Visitor's pictures are in. A demo login gets in seconds later, and nothing asked again, so a page behind the sign-in was compared as Visitor alone, who is sent to sign in. Seen on `main` in a plain local garden too (nothing after 60 s). Now they are asked for again when a user gets in.
- **A before and after in a preview tried a demo login on every app,** those whose server draws the pages too, though the rule said none. It goes by the garden's own switch now.

## Left open

- A real Lovable preview, with a build of this branch installed by commit as in the earlier runs.
- TanStack Start and Next.js in a preview ([known issues](../known-issues.md)).
- More comparisons are now made beforehand where a demo login gets in: the lab's timings from zero need a new look.
