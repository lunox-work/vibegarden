# Run: starting more apps, and the garden inside the dev server, 2026-12-19

Tier 1 of `npm run corpus` again on the 11 apps of [the first run](2026-12-18-sign-in-corpus.md) that didn't start, install or finish, and the 5 whose demo login waited on "Vibegarden isn't part of the app's dev server", after [E4 and E5](../specs/2026-12-18-sign-in-that-holds-design.md#e4-starting-more-apps): once with `--no-init` (the garden beside the app, as before) and once with `vibegarden init` run in each clone first (the default). Apps are described by stack alone.

## Setup

- 11 apps: 3 Vite single-page apps (Supabase, Firebase, Clerk), 5 Next.js (Clerk, Auth.js twice, Better Auth, its own session), 3 with another framework (SvelteKit with Supabase, TanStack Start with Better Auth, React Router 7 with its own token).
- On the person's own machine, two apps at a time, `--lean`, alongside other agents' corpus runs: the load average was between 17 and 90 during the runs, so the times are long and the edges of the deadline are noisy.
- Vibegarden at this branch, which also has D2 and D4 merged since the first run: a change between the first run and these is not all E4's and E5's.

## Outcomes, by stack

| App | First run | `--no-init` | with init |
|---|---|---|---|
| Vite × Supabase | nothing behind a check | nothing behind a check | nothing behind a check |
| Vite × Firebase | didn't start | didn't start (the app's own checker) | didn't start (the same) |
| Vite × Clerk | nothing behind a check | demo, 7 of 7 | demo, 7 of 7 |
| Next.js × Clerk | didn't start (`--port`) | didn't start (its database script) | didn't start (the same) |
| Next.js × Auth.js | nothing behind a check | nothing behind a check | nothing behind a check |
| Next.js × Auth.js, pages folder only | ran out of time | nothing behind a check | some, 1 of 29 (init can't set up a pages folder: run beside) |
| Next.js × Better Auth | ran out of time | none, in time | ran out of time |
| Next.js × its own session | none | none | none |
| SvelteKit × Supabase | none | none | some, 1 of 12, by the app's own server |
| TanStack Start × Better Auth | didn't install | nothing behind a check | nothing behind a check |
| React Router 7 × its own token | didn't start (`.ts`) | nothing behind a check | ran out of time |

| | First run | `--no-init` | with init |
|---|---|---|---|
| didn't start | 3 | 2 | 2 |
| didn't install | 1 | 0 | 0 |
| ran out of time | 2 | 0 | 2 |
| a user with a page in | 0 | 1 | 3 |

Every control on all 11 apps, in both runs, was refused, and no write or demo token reached the backend.

## What started them

- The install refused by pnpm's engine check installs: the workspace's own `engineStrict: true` beat `npm_config_engine_strict=false`, so the option is also passed on the command, and the workspace's setting is set to false in the clone for the run, since its dev script runs `pnpm` again through `run-p`.
- The `.ts` dev script starts with tsx.
- The script that refused `--port` runs as it is now, with `PORT` alone; it then stopped on its own database: its dev script starts a local Postgres and runs migrations against the made-up `DATABASE_URL`, which nothing listens at. Before that, its settings check refused the made-up value of a log level, now `info`.
- Of the two counted as "refused an option" in the first run, the other never did: the app's own Vite config runs a checker that crashes on the ESLint its lockfile installs, a few seconds after the server is up. It is now `didn't start: it stopped: …`.
- The two large Next.js apps finished within the deadline beside the app once the clock started after the dev server answered and their pages were asked for once first (74 s for 13 pages on one). With the garden inside the dev server one ran out again: that garden has no limit on the pages it pictures.

## The garden inside the dev server

- init set up 10 of 11 clones (a Next.js app with a pages folder only can't have the route). Its own way into the app's server, `server`, got a user in on one: 1 of 12 pages of a SvelteKit × Supabase app, the rest sent to its sign-in page.
- The other Next.js apps didn't open with it: one has no Prisma client (installs run no scripts), one's own session wasn't found in its code, one ran out of time.
- Found on the way and fixed: `withVibegarden` gave Next 15.6 canaries Next 15's Turbopack rules, which they refuse, so that app's dev server didn't start with init; and the Vite plugin's middlewares came after TanStack Start's, which answered `/vibegarden` itself and drew its pages before the garden's requests were told apart.

## To fix next

- A dev script that starts the app's own database: keep a database address on this machine that the app's own script serves.
- `prisma generate` after a no-scripts install.
- The garden inside the dev server pictures every page: a limit for the corpus, or a longer deadline with init.
