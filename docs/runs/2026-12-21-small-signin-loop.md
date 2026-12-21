# Run: a small loop on the sign-in taken with no click, 2026-12-21

Status: done. The 20 December runs ([almost every time](2026-12-20-sign-in-almost-always.md), [still trying](2026-12-20-still-trying-again.md)) used the whole list of 61 apps, some two hours a pass. This one kept the loop small: one app for each stack with a stand-in, the sign-in matrix, one long hold, then a fix, then the same again. Apps are described by stack alone.

## What was run

- **The corpus, one app a stack** (`--jobs 1 --lean`, a load average of 2 to 3):
  - tier 2 on Vite × Supabase, Next.js × Supabase, Vite × Firebase, Next.js × Firebase, Next.js × Auth.js and Next.js × Better Auth (two apps for each of the last two, the second asking for a password);
  - tier 1 on Vite × Clerk and Next.js × Clerk, which have no stand-in.
- **The sign-in matrix** on the 20 December commit, all cells.
- **A 30-minute hold** on Next.js × Supabase (`signin --hold 30m`).

## What the corpus said

| Stack | Result |
|---|---|
| Vite × Supabase, Next.js × Supabase | all six tries passed on both: this browser's sign-in, the window, a saved one, one that ran out, one signed out (someone else's has no admin to be kept for) |
| Next.js × Auth.js, Next.js × Better Auth | a provider's button alone on the apps tried: no made-up person can sign in, so only a demo login was measured (Better Auth: 2 users in by a private copy) |
| Next.js × Firebase | the one gated page is an `/admin` area, which is Admin's alone, so Member has no page to be judged by: the tries for Member are a harness expectation that doesn't apply, and Admin was in |
| Vite × Firebase | the app's own type and lint checker stops its dev server ("Invalid Options"): not started |
| Vite × Clerk, Next.js × Clerk | "nothing behind a check": with made-up keys Clerk never loads, so no page ever stops a visitor. Not measurable without a real key |

The corpus found no fault in what it can sign in to, so the matrix and the hold carried the rest.

## The 30-minute hold, Next.js × Supabase

Tokens that last 225 seconds, the person's page opened and closed, the garden started again, a sign-out and in:

- users stayed in on 20 of 20 checks;
- said to have run out on 4 of 4, once the copy fell due;
- let go on 2 of 2 after a sign-out;
- the person's own sign-in was refused 0 times, and nothing was renewed by the garden's browser or with a copy's token.

The 20 December hold of this stack had run before the last renewal fix; this is it after.

## What the matrix found

The matrix has no stack the corpus can't reach, so it was grown with the shapes the code's own checks suggested, and each was run on the 20 December commit first:

| Cell | Before | After | Cause |
|---|---|---|---|
| Appwrite's `cookieFallback` | out | in | the key, `cookieFallback`, and the value, `{"a_session_<id>": "<hex>"}`, neither say session nor hold a JWT, so nothing looked like a sign-in and none was tried |
| a token in localForage's IndexedDB | out | in | only a database named for a session was read; this one is named for the library |
| a page that sends a visitor home (`if (!user) router.push("/")`) | out, both kinds | in, both | nothing stopped a visitor, so Member was "the same as Visitor" and nothing was judged by the page |

Also named now as a session: a key or cookie with `logged_in` (WordPress's cookie, which is HttpOnly and was taken already) or `bearer`. idb-keyval's `keyval-store` stays out, as an app's cache.

The whole matrix after the three: 30 cells in, 13 controls refused, 0 false in.

### The one with the widest reach: sent home

Any app that keeps a page for those signed in this way, with a sign-in page of its own, never had a sign-in taken with no click, and said "the same as Visitor" about the user. Now a visitor sent up to Home or a page above it is "a reason to look": Member joins and keeps its ask, and this browser's sign-in is judged by opening that page, kept only when the page it opens shows more than the one the visitor was sent to. A redirect elsewhere (`/old` to `/new`), down (`/docs` to `/docs/intro`) or from a way in counts for nothing. Not measured on a real app's pages yet: the matrix's two cells are the evidence, and the corpus apps tried had no page sent home.

## Again with the three changes

The same apps, one at a time: Vite × Supabase and Next.js × Supabase in by a saved sign-in, as before (4 of 4 pages and 3 of 4); Next.js × Firebase, Next.js × Auth.js, Vite × Clerk and Next.js × Clerk the same as in the first pass; every control refused, and nothing written to a backend. No cell has fewer users in than before.

## Not tried

- A recording of the app's own responses standing in for its backend (the note a colleague's session brought from another tool's docs). Nothing in it changes how a sign-in is taken, and it is a measurement of its own: left for a session of its own.
- The Lovable preview (sign-ins off there) and the demo logins: the loop stayed on the sign-in taken with no click, as asked.

## To fix next

1. **Sent home on real apps.** Find one or two among the corpus's 61 (`visitor.pages` in each record, now kept: path, status, where it landed) and run them with the garden inside, to see that Member's ask shows once and the copy is kept.
2. **Tier 2's Member where the only gated page is an area's** (`/admin`): the harness expects Member to be kept; it should expect the person to be Admin.
3. **Clerk with a real development key** to measure the no-click sign-in there; the matrix's Clerk cell holds a made-up cookie.
4. **Needs the app suite and a lab regrow** (the gather runs them): a page sent home now changes which journeys are asked for.
