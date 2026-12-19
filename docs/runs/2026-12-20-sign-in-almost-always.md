# Run: a sign-in that gets in almost every time, 2026-12-20

This is part F of [the sign-in plan](../specs/2026-12-18-sign-in-that-holds-design.md#f-a-sign-in-that-gets-in-almost-every-time), measured once all of it was built (F1 to F8, at `2df5eb0`). It has three parts:
- every tier of `npm run corpus` on the same 61 apps as [E8's run](2026-12-19-sign-in-corpus-loop.md);
- the sign-in matrix;
- the 45-minute holds.

This run is the new score (`test/corpus/score.json`). Apps are described by stack alone.

## Setup

- **Corpus:** run one app at a time (`--jobs 1`, `--lean`), with `vibegarden init` in each clone.
  - Tier 0 read the 4 apps that tier 0 leaves out of tier 1.
  - Tier 1 opened the other 33.
  - Tier 2 signed in on 24: Supabase, Firebase, Auth.js Credentials and Better Auth with a password, now that each has a stand-in (F5).
  - The three were combined into one run.
- **Time and load:** the run took 2 hours 10 minutes. Other sessions kept the machine busy, with a load average between 12 and 17. A quiet machine would have given fewer timeouts (see "still trying" below).
- **What it ran on:** the garden answered inside the dev server on all 31 apps that started a garden. The fallback to the garden beside the app (F1) was needed on none of them.

## The three aims

| Aim | Met | What was measured |
|---|---|---|
| If the person signed in once, 95 in 100 users stay in across restarts and expired sessions | yes, on the two stacks held | 45-minute holds after F7 (tokens of 5 minutes, the person's page opened and closed, the garden started again, a sign-out and back in). Vite × Supabase: users stayed in on 35 of 35 checks. Next.js × Supabase: 34 of 34, run before F7's last fix. Every copy that ran out was said to have run out (6 of 6, 7 of 7). Every sign-out let the user go. The person's own sign-in was never refused, and nothing was renewed with a copy's token. Before F7, the three-hour Vite hold stayed in on 62 of 75 checks. |
| If nobody signed in, 8 in 10 users get in on the four main stacks | no | Vite × Supabase 13 of 20, Next.js × Supabase 4 of 9, Next.js × Auth.js 0 of 8, Next.js × Clerk 1 of 7 (below) |
| At most 2 of 61 apps don't start | no, 4 | 14 in E8's run. Of the 4: 1 didn't start (a dev server that rejects its options) and 3 ran out of time under load |
| Provider-only sign-in, Clerk's hosted sign-in and hosted Supabase stay "the person signs in once, and it holds" | yes, by design | Nothing in F types into those sign-ins. The holds above are that promise, measured |

## Cells, beside E8's run

"Got in" is the report's measure: a user with a page in, either by a sign-in or by a demo login's sketches. "Signed in" means the made-up person typed into the app's own form against the stand-in (tier 2), and the saved copy got in.

| Cell | Apps | Users | Got in, E8 | Got in now | Signed in, E8 → now |
|---|---|---|---|---|---|
| Vite × Supabase | 13 | 20 | 12 | 13 | 8 → 9 |
| Next.js × Supabase | 8 | 9 | 4 | 4 | 3 → 3 |
| Next.js × Auth.js | 8 | 7 → 8 | 0 | 0 | – |
| Next.js × Better Auth | 6 | 3 → 10 | 1 | 3 | – |
| Next.js × Clerk | 7 | 2 → 7 | 0 | 1 | – |
| Next.js × its own session | 1 | 1 | 1 | 1 | – |
| Vite × Firebase | 3 | 2 → 4 | 2 | 4 | – |
| Next.js × Firebase | 3 | 2 | 2 | 2 | – |
| Vite × Clerk | 3 | 4 | 1 | 1 | – |
| Another framework × Supabase | 1 | 1 | 1 | 1 | 1 → 1 |
| Another framework × Firebase | 1 | 1 | 1 | 1 | – |
| Another framework × Better Auth | 1 | 1 | 0 | 0 | – |
| Own tokens and no sign-in (6 apps) | 6 | 0 | 0 | 0 | – |

- **Users:** 25 of 53 got in in E8's run, and 31 of 68 now. There are more users because 10 more apps now start, and their gardens list their users (F1).
- **Apps that didn't start, install or finish:** 4, down from 14.
- **Controls:** every control on every app was refused.
- **Score check:** `report --check` against the score passes, with no cell getting fewer users in than before.

## Did anything get worse?

- **Users in, by cell: no.** No cell has fewer users in than in E8's run.
  - The mid-F checkpoint (`f12-full`, at a load of 20 to 40, two apps at a time) had more in two cells: Next.js × Supabase 5 and Next.js × Auth.js 1. In this run both are back at E8's numbers.
  - The Auth.js user was a demo login's sketch. Here it was still being tried when the garden settled.
- **The sign-in the garden takes with no click: no.**
  - The matrix of common ways a site keeps a session was run on the merged branch. All 26 setups where the person signed in got in, and all 12 controls were refused.
  - Every setup that got in at `c4b036d` (18 December morning) gets in now.
  - Two setups that didn't get in then do now: Firebase in IndexedDB, and a token kept only in sessionStorage.
  - Setups added since all get in: a page that is slow to answer, a panel with no form, a language prefix, and a base path.
- **Writes the backend heard: unchanged.**
  - The same Next.js × Supabase app had two writes to one table on opening a page: one from the app's server, one from a browser. It had them in E8's run and in every run since.
  - The tier-2 stand-in also hears the corpus's own person browser, so this record can't tell whether the browser write came from the garden. It is left as found (see "To fix next").

## Why nothing got in, most frequent first

These are counted by user, or by app for an app that stopped.

| n | Reason | What it was |
|---|---|---|
| 15 | `still-trying` | A demo login was still being tried, or its private copy made, when the garden settled. On 11 apps at tier 1, under load, most of them Next.js with Better Auth, Auth.js or Clerk. This is the largest single reason the Auth.js, Clerk and Better Auth cells stay low |
| 13 | `needs-dev-server` | A demo login waiting on the garden inside a dev server it isn't part of. These are the tier-2 apps where the harness found no form to type the made-up person into, so only a demo login was left |
| 6 | `needs-copy` | The app's server kept the demo login out, and its private copy didn't get far enough |
| 4 | `nothing-behind-a-check` | No page stops a visitor |
| 3 | `demo`, `sent-away`, `timed-out` (each) | |
| 1 each | `app-error`, `blank`, `no-start`, `not-found`, `other` | |

Tier 2 failed on 10 apps:
- On 8, the harness found no form to type the made-up person into: pages it doesn't guess, sign-up first, a magic link, or OAuth alone.
- On 2 Supabase apps the person signed in. Then a copy didn't open the page that had stopped a visitor (one), or no page stopped a visitor at all (the other).

## What moved because of F

- **F1, starting every app.** Apps that didn't start went from 14 to 4: the route answers ahead of Next's middleware, plus `prisma generate`, a database the dev script starts, native packages, and a stale `.next`.
- **F4 and F5, more users counted.**
  - Next.js × Better Auth users went from 3 to 10, and from 1 to 3 in. A Better Auth server in another repository is answered, and memberships are read from foreign keys.
  - Vite × Firebase went from 2 to 4 users, all 4 in, though in by a demo login and not by the Firebase sign-in. F5 found that on 4 of 7 Firebase apps the person could sign in against the emulator. The garden got a user in on 2, and some of those apps have no page that stops a visitor.
- **F2, F3, F6, F7 and F8 are measured by the holds and the matrix,** not by the corpus. Tier 2 opens its own pages, so a sign-in that holds or a base path shows here only as the same numbers, not as more users.

## To fix next

1. **Demo logins under load.** Users ran out of time while a demo login was still being tried, most of them on Next.js with Better Auth, Auth.js or Clerk. Either a demo login gets its own time, separate from the garden settling, or the corpus waits for it.
2. **Tier 2's sign-in forms.** On 8 apps no form was found: sign-up first, magic links (the mailbox exists but is unmeasured), and pages the harness doesn't guess.
3. **The writes on one Next.js × Supabase app.** Tag the corpus's own browser so the stand-in can tell it from the garden's.
4. **The two apps that still stop:**
   - a dev server that rejects its options;
   - apps that run out of time on a busy machine.
