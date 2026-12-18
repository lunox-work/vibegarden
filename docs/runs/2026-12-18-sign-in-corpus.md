# Run: the first sign-in corpus, 2026-12-18

The first run of `npm run corpus` ([spec](../specs/2026-12-18-sign-in-that-holds-design.md#c-a-corpus), [how to run it](../development.md#tests)) on a list of 26 public open-source apps, each pinned to a commit. Apps are described by stack alone.

## Setup

- 26 apps: 10 Vite single-page apps (9 React, 1 Vue), 10 Next.js (App and Pages Router, 14 to 16), 5 with another framework (SvelteKit, React Router 7 and 8, TanStack Start, Nuxt) and an Astro blog with no sign-in as a control.
- By sign-in library: Supabase 8, Auth.js or NextAuth 4, Better Auth 3, Firebase 3, Clerk 2, the app's own session or token 5, none 1.
- On the person's own machine, two apps at a time in one shared browser, made-up settings, a backend that knows nobody, packages deleted after each app (`--lean`). Tier 1 ran as two runs (the 10 apps the list marked for it, then the other 13 that passed tier 0), summed here.

## Tier 0, read

26 apps in 7 s, 0.3 s median. 23 read with a sign-in library and a page behind a check. 3 went no further: the Astro control (right), a Nuxt app with its own sessions and a Vue app with its own API token (both have a sign-in that the read missed).

## Tier 1, open

23 apps in about 21 minutes, 94 s median an app, 294 s longest.

| Outcome | Apps |
|---|---|
| a demo login got in | 4 |
| some pages opened by a signed-in user | 4 |
| none | 4 |
| nothing behind a check once open | 5 |
| didn't start | 3 |
| ran out of time (180 s) | 2 |
| didn't install | 1 |

Users that got in, by cell, with no real sign-in: Vite × Supabase 8 of 10 (7 by answering what the page asks, 1 inside), Next.js × Supabase 1 of 1 (a copy), Next.js × Firebase 1 of 1, another framework × Firebase 1 of 1. None in any Auth.js, Better Auth, Clerk or own-session or own-token app (0 of 6 users across 12 apps).

Why nothing got in, most frequent first:

- 5 apps: the demo login waited on what only the garden inside the app's dev server can answer ("Vibegarden isn't part of the app's dev server").
- 5 apps: some pages opened, the rest sent to a sign-in page, blank, or the app's not-found page.
- 3 apps: the dev server didn't start: two dev scripts refused an option the corpus passes (one names `--port`), one runs a `.ts` file that plain Node can't.
- 3 apps: a demo login opened none of its pages (a sign-in gate, a redirect, a timeout).
- 2 apps: ran out of time on the larger Next.js apps (one with 29 pages for its user).
- 1 app: install refused by the pnpm engine check.

## Tier 2, sign in

The 8 Supabase apps (the only sign-in service with a stand-in so far), 16 minutes, 205 s median an app.

- 5 of 6 Vite × Supabase apps: the made-up person signed in through the app's own form, and the window and a saved sign-in each got in. This browser's sign-in got in on 4; on the fifth it signed in but ran late and observed no page. The sixth app has nothing behind a check once open.
- The Next.js and SvelteKit Supabase apps (server-side sessions): no sign-in form took the made-up person, and the window found no signed-in session within five minutes.
- Someone else's sign-in was kept for the admin, not the member, where there was an admin.

## Controls

Every control on all 23 apps in tiers 1 and 2 was refused: no empty or visitor's state was taken as a sign-in, and no demo token reached a backend. Hosts other than the local backend that a page asked for were dropped and noted: font, image and analytics hosts, Google's sign-in, and a Clerk test address.

## What failed, to fix next

- **A session that ran out**: in every app that signed in, the garden still got in after the session's time ran out and never said it had run out ("after a minute ok", garden refreshes 0). Either the stand-in's expiry is not enforced, or the app's own Supabase client renewed it. To find out which before anything changes in the garden.
- **Signed out**: in the same apps, a copy kept getting in after the person signed out. Likely the stand-in doesn't end the session on sign-out; to check the same way.
- **The run's own record**: a failed try's reason is empty; the reason is only in its `got`. Two admins are counted as "in" by this browser's sign-in with 0 of 9 pages opened, which should be "none".
- **Writes**: on one Vite × Supabase app the backend heard 2 writes after the sign-in. The record keeps their count, not what they were, so whether the app or the garden made them is unknown. Keeping the method and path of each is the next step.
- **Unrelated**: the commit check failed once under load on `test/changes.test.mjs` ("300 merges … as many git processes as one of 3", 5 against 4); it passed alone in 9 s and on the next commit.
