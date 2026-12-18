# Run: the sign-in corpus at 61 apps, 2026-12-19

Every tier of `npm run corpus` on the list grown for [E8](../specs/2026-12-18-sign-in-that-holds-design.md#e8-a-list-that-stands-for-the-apps-people-make), with E1 to E7 built. It is the new score (`test/corpus/score.json`). Apps are described by stack alone.

## Setup

- 61 apps: the 26 of [the first run](2026-12-18-sign-in-corpus.md) and 35 more, weighted as E8 asks. By what tier 0 read: Vite × Supabase 13 (7 new), Next.js × Supabase 8 (7 new), Next.js × Clerk 7 (6 new), Vite × Clerk 3 (2 new), Firebase 7 (4 new), Next.js × Auth.js 8 (4 new), Better Auth 7 (4 new), and the rest from before (own sessions or tokens, three apps with no sign-in). Two of the new apps found as Vite × Supabase read as Vite × Clerk (they have both), and one as Vite with its own token.
- Candidates came from `npm run corpus -- find` and from GitHub's repository search, each with a permissive licence, pushed within the year, with the library in its own `package.json`. Each is pinned to a commit, with `expect` unset.
- Tier 2 on the 25 apps whose note says Supabase, tier 1 on the other 36, two apps at a time, `--lean`. Tier 1 ran with `vibegarden init` in each clone (the default since E5); tier 2 runs the garden beside the app. The machine was quiet: a load average between 2 and 7.
- The garden inside the dev server now pictures 12 pages a journey, as the corpus's own gardens do (`VIBEGARDEN_PICTURE_LIMIT`).

## Cells against the aims

"Got in" is the report's: a user with a page in, whether by a sign-in or by a demo login's sketches. Sign-ins: the made-up person typed into the app's own form against the stand-in (tier 2), then the saved copy.

| Cell | Apps | Users | Got in | Of them, signed in | Aim | Met |
|---|---|---|---|---|---|---|
| Vite × Supabase | 13 | 20 | 12 | 8 | 9 in 10 (18) | no |
| Next.js × Supabase | 8 | 9 | 4 | 3 | every user (9) | no |
| Next.js × Auth.js | 8 | 7 | 0 | 0 | half (4) | no |
| Next.js × Better Auth | 6 | 3 | 1 | 0 | half (2) | no |
| Next.js × Clerk | 7 | 2 | 0 | 0 | half (1) | no |
| Next.js × its own session | 1 | 1 | 1 | 0 | a third (1) | yes |
| Vite × its own token | 2 | 0 | 0 | 0 | a third | – |
| Another framework × its own token | 1 | 0 | 0 | 0 | a third | – |
| Vite × Firebase | 3 | 2 | 2 | 0 | – | – |
| Next.js × Firebase | 3 | 2 | 2 | 0 | – | – |
| Another framework × Firebase | 1 | 1 | 1 | 0 | – | – |
| Vite × Clerk | 3 | 4 | 1 | 0 | – | – |
| Another framework × Supabase | 1 | 1 | 1 | 1 | – | – |
| Another framework × Better Auth | 1 | 1 | 0 | 0 | – | – |
| No sign-in (3 apps) | 3 | 0 | 0 | 0 | – | – |

Apps that didn't start, install or finish: 14, against an aim of 2 at most. Every control on every app was refused.

`report --check` against the score before it (the first run's tier 1, 23 apps) holds: no cell got fewer users in.

## Did anything get worse?

- **Users in: no.** Against the first run, two users went the other way. A Vite × Supabase app's admin wasn't on the tree tier 2 records (the first run had it at tier 1, by a demo login). A Next.js × Supabase app's member went from demo (by a private copy) to none. Both come from how tier 2 records its users, not from a change in Vibegarden: it records them from the garden it opened again after the saved try, which has no private copies, and with no sign-in saved (the app's form wasn't found) the member there opened none of its pages. Under E1's rule, a user that opened none of its pages is `none`.
- **Apps that stopped: yes, a regression.** 14 stopped, against 6 on 23 apps before. 11 of them are Next.js apps where the garden inside the dev server didn't answer. The app's middleware sent `/vibegarden` to its own sign-in page or to a locale prefix, or a page behind it failed (a missing Clerk key, an error tracker refusing a made-up address, a database query). Run again on the same 11 with `--no-init` (the garden beside), 10 started and finished and 1 ran out of time. None of them signed in either way; beside, one got a demo login's sketches by a private copy. Of the first run's apps, two that finished before stopped this time for this reason. The rest that stopped stopped before too (a Vite checker, a database script), or are new.
- **The ran-out and signed-out tries hold.** Of the 12 apps where the made-up person signed in, ran out is `ran-out` on 10 and `renewed` on one. On that Next.js × Supabase app the app's server renewed the copy from its refresh token 6 times, so it kept getting in. On the 12th the try failed: that app's server asked to renew the copy 7 times, and afterwards the person's own fresh sign-in was refused. The copy's refresh token is the person's, so the app's server most likely used it up before the person's page could. That is the risk in [known issues](../known-issues.md), now seen. Signed out is `signed-out` on all 12.

## Why nothing got in, most frequent first

Counted by user (by app for an app that stopped):

| n | Reason | What it was |
|---|---|---|
| 15 | `needs-dev-server` | A demo login waiting on the garden inside the dev server: tier 2 runs the garden beside the app, and so did the tier-2 Vite × Supabase apps with no form the harness could find |
| 13 | `no-start` | 11 Next.js apps whose garden inside the dev server didn't answer (above), a Vite checker, and a native package missing from an install with no scripts |
| 5 | `other` | A demo login still trying when the garden settled ("trying: opened N of N pages so far"): not on the list yet |
| 5 | `needs-copy` | The app's server kept the demo login out: it needs a private copy of the app |
| 4 | `nothing-behind-a-check` | No page stops a visitor (three apps with no sign-in, one whose pages read as open) |
| 3 | `demo` | A demo login opened the pages: sketches, not a sign-in |
| 3 | `sent-away` | Pages sent elsewhere for a signed-in copy |
| 1 each | `app-error`, `blank`, `not-found`, `timed-out` | |

Tier 2 runs failed on 13 apps. On 9, the harness found no form to type the made-up person into (pages it doesn't guess, sign-up first, a magic link, or OAuth alone). On one, the made-up person signed in but no copy of it opened a page (pages still asked to sign in). On one, ran out failed as above. On 3 (one of them also without a form), the backend heard writes from the garden's browser or the app's server: Supabase functions, inserts and an update made on opening a page, to the hosted Supabase host, which the writes guard doesn't cover unless `writeHosts` names it.

## To fix next

1. **The garden inside a Next.js app's dev server, behind its middleware.** It took 11 apps from started to stopped. The route should answer before the app's middleware does (the Next host's matcher, or init adding `/vibegarden` to the middleware's exclusions), or the corpus should fall back to the garden beside the app when the one inside doesn't answer.
2. **A copy whose app renews it on its server.** Drop the refresh token from a copy taken for an app whose server reads the session, so the app's server can't rotate the person's token.
3. **Writes to a hosted Supabase that `writeHosts` doesn't name.** The garden knows the app's Supabase host from its code: guard it without a setting.
4. **Tier 2's own gaps.** Run the garden inside there too, record users from the first garden rather than the one opened again, and find more sign-in forms (sign-up first, other paths).
5. **"Still trying" as a reason of its own,** in place of `other`.
