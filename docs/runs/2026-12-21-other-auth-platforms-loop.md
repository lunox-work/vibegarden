# Other auth platforms: a second small sign-in loop (21 December 2026)

One open-source app per stack where the first loop (the small loop, on its own branch) couldn't reach: Next.js and React Router with Firebase, Next.js with Better Auth, and, read from the code alone, Auth.js and Clerk. Tier 2 of `npm run corpus -- signin`, `--lean`, one app at a time. Apps are described by stack and count; none is named.

## What the harness got wrong, and was fixed

- **Tier 2 signed in as Member where Member has no page behind a check.** On three Next.js × Firebase apps the only page behind a check is the admin's (`/admin`); Member had 0 gated pages, so every try after the first read "nothing behind a check" or "first refused". The harness now signs in as the first user who has pages to be judged by (Member, else Admin), and, for Admin, holds the made-up person as the admin and skips "someone else's" (it is theirs).
- Result, 4 Firebase apps (3 Next.js, 1 React Router): 3 signed in all tries (Admin in by the saved sign-in 3/3 or 4/4, Member by the demo login 2/2 on one), controls refused 2/2 on each. Before: 0 of 3 had a meaningful row.

## What it showed about the product

- **A guard that draws the not-found page in place** (React Router × Firebase, 1 app): a layout route renders the app's 404 component while there is no user. The visitor's picture says "Showed the app's not-found page" (a failed page, a gap), no page is stopped at a sign-in, so nothing asks the person and Member has "nothing behind a check". Honest, but the person is never asked. Not built: asking on a not-found screen would ask people for pages that are simply broken. Written in [known issues](../known-issues.md).
- **Better Auth × Postgres** (2 apps): the garden's own demo login got in by a copy on both (1/1 each). The corpus's browser try found no form: one app requires a verified email, so its sign-up doesn't sign the person in and its sign-in refuses an unverified one; on the other the schema push failed, so no account could be made. Harness limits, not the product's; the demo login is unaffected.
- **Auth.js** (3 apps) are all provider-only (GitHub, Google): no password or mail for a stand-in to use, so nothing to try but the garden's demo login.
- **Clerk** (4 apps): the matrix's Clerk cell (a short `__session` with `__client_uat` and `__clerk_db_jwt`) was already in. A real development instance renews `__session` through the frontend API on a host that isn't this machine, which the local-only browser doesn't reach; a copy of a real Clerk session is therefore taken as in at the start and expected to run out within about a minute. The app's own dev key isn't something a corpus has, so this stayed the matrix's measure, not a real run.

## Left open

- Asking the person where a guard draws the not-found page: needs a way to tell a guard from a broken page.
- Better Auth with a verified email: the harness could mark the made-up person as verified in the copy's database.
