# Run: sessions a copy signs itself, 2026-12-19

Tier 1 of the corpus ([spec](../specs/2026-12-18-sign-in-that-holds-design.md#e6-sessions-the-copy-can-sign-itself)) on the 12 apps whose sign-in is Auth.js, Better Auth, Clerk or the app's own session or token, before and after E6. Apps are described by stack alone. The machine was shared with other runs: its load average stood between 30 and 90 through both runs, about ten times a quiet one, and most of what timed out timed out for that.

## The apps

- Clerk: a Vite single-page app, a Next.js 16 app with Drizzle.
- Auth.js or NextAuth: four Next.js apps (14 to 16, App and Pages Router), with Drizzle or Prisma, two of them on Neon's serverless driver.
- Better Auth: two Next.js 16 apps (one on Neon's serverless driver, one a client of a sign-in server in another repository), a TanStack Start app with Prisma.
- The app's own session or token: a Next.js 15 canary with its own jose cookie on Drizzle, a React Router 7 app with Express and Prisma, a Vite app with a token from another server.

## Users in, by cell

A user counts where a page it opened shows something a visitor wasn't shown. Every page a demo login or a copy opened is a sketch, never observed.

| Cell | First run (18 Dec) | Before E6, D2 merged | E6, 180 s | E6, 480 s and the warm-up |
|---|---|---|---|---|
| Vite × Clerk | 0 of 1 | 1 of 1 (in the browser) | 1 of 1 | — |
| Next.js × Clerk | didn't start | didn't start | didn't start | — |
| Next.js × Auth.js | 0 of 4 | 0 of 4 | 0 of 4 | 1 of 4 (1 of 29 pages, in the browser) |
| Next.js × Better Auth | 0 of 3 | 0 of 3 | 0 of 3 | 0 of 3 |
| another framework × Better Auth | didn't install | didn't install | didn't install | — |
| Next.js × own session | 0 of 1 | 0 of 1 | 0 of 1 | 1 of 1 (4 of 4 pages, a copy) |
| another framework, Vite × own token | 0 | 0 | 0 | — |

Controls: every one `refused` in every run. The backend heard no write and no demo token.

In all, 1 of 12 users before E6 (the Vite × Clerk app, in the browser, from work merged since the first run, not D2), 1 of 12 after it at 180 s, and 3 of 12 with the longer deadline and the warm-up. The last column ran only the apps that had run out of time or whose copy's pages timed out (two Auth.js apps, a Better Auth app, the own-session app); the others keep their 180 s row. What D2 alone gained in these cells: nothing the corpus could see. Every app D2 was for either reached its database through Neon's driver or never got as far as asking for a copy.

## Each copy, asked directly

The corpus records only what the garden pictured in its deadline, so each app's copy was also started as the garden starts it, and its pages asked for with each user's cookies:

| App | Before E6 | After |
|---|---|---|
| Next.js 16 × Clerk × Drizzle | the copy didn't start (its server is in a `dev:*` script) | member and owner open the dashboard and profile; a visitor is sent to sign in |
| Next.js 15 canary × its own jose cookie × Drizzle | didn't start (Turbopack refused the linked packages) | member and owner open the dashboard pages |
| Next.js 14 × Auth.js 5 × Drizzle on Neon over HTTP | sent to sign in: its session row out of reach | member opens the dashboard and billing |
| Next.js 16 × Better Auth × Drizzle on Neon over a WebSocket | an error page: the database out of reach | every user signed in, then sent to set up an organization: the rows a membership stands on aren't made |
| Next.js 16 × a Better Auth server in another repository | sent to sign in | the same: not done |

## What kept the rest out

- **The machine's load**: a copy's pages, compiled by Next on first visit, outlasted the picture's 15 s; a copy that took more than its 90 s to open; deadlines of 180 s. The garden now asks a copy for each of a journey's pages once before picturing them: with that, the own-session app's member went from 2 of 4 pages to 4 of 4.
- **The Auth.js app on Neon over HTTP**: its copy signs the member in (the app sends them from its home page on to the dashboard, as it does a signed-in person), but the dashboard and billing show a blank page in the garden's browser, where a request with the same cookies gets them whole. Not yet known why.
- **The corpus's own start** (E4): the Next.js × Clerk app's settings check refused a made-up value for a setting that takes a list of words; an install refused by pnpm's engine check; a `.ts` server; a dev server slow to answer.
- **No page behind a check once open**: two Auth.js apps' visitors were never stopped, one with an error page on its only page, so no copy was asked for.
- **A Better Auth app's visitor got errors on every page** in the E6 runs, where the run before saw them sent to sign in, so no copy was asked for; not reproduced on a quiet machine.
- **A copy's database makes no rows a membership stands on** (an organization), and a Better Auth server in another repository isn't stood in for.

## Also seen

- A copy's server called a payment provider's API with the made-up key and was told no. A copy holds back only its database's writes and Supabase's, as [known issues](../known-issues.md) says.
