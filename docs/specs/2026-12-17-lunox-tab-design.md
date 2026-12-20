# The lunox tab: what the app is, who uses it, and how the garden got in

Status: partly built. Phases 1, 2, 3 and 5 built 17 December 2026, with the **auth** reset, released in 0.6.2; phase 4 (the app's own dev sign-in) built 18 December 2026, released in 0.6.9. `people` in settings is not built. The tab this record calls lunox is labelled **settings** (`src/viewer/dev.js`).
Since then: the tab lost its **Next** part and everything to copy or run: it shows what the person building the app sees, and they may not know a command line. The stand-in on the server runs by itself, adapted to the app's sign-in and database, with no setting (section 5, As built). It is now one of the ways of the [demo login](2026-12-17-demo-login-design.md), which is what people see: the person chooses to show a tree with it, and the tab says what each user's demo login opened and how. Where this spec says sketch, read a page opened with a demo login.
Since then: phase 4 is built as `devSignin` in settings, keyed by the journey's name (`"member"`, `"admin"`), not on a `people` entry, and read from `tests.json` alone. It is tried after a saved sign-in, judged as this browser's sign-in is, saved with its own mark and logged with way `dev`; one that doesn't get in isn't tried again until its setting changes. The tab names each user's by path or cookie name alone, the door the code shows and, where none is set, the setting to copy, or for an app with no door the words for a coding agent: the one thing to copy the tab holds, against decision 4 ([a sign-in that holds](2026-12-18-sign-in-that-holds-design.md#d3-the-app-signs-in-by-itself), D3).
Since then: the log of section 6 is on with or without the dev tools wherever there is an output folder, and each finished try is also a line of `<out>/signin/log.jsonl`, which **auth** and **all** remove ([a sign-in that holds](2026-12-18-sign-in-that-holds-design.md#b-a-record), B). The marked-value search of section 8 runs over that file too. The tab still reads the ring.
Since then: the order of section 5 is unchanged, but within a demo login's ways the one that last opened a user's pages is tried first, kept in `<out>/signin/ways.json` and forgotten once it fails ([a sign-in that holds](2026-12-18-sign-in-that-holds-design.md#e7-learning-from-the-persons-own-runs), E7). It changes the order alone, never what counts as in.

The tree, its pictures, the live frame and the history all depend on who the garden is signed in as. When a sign-in fails, they go bare and don't say why. This happens most in apps that check the sign-in on their server.

This spec covers two things:

- A **lunox** tab in the Dev panel that says what the app is built on, who its users are, and how the garden got in as each of them, step by step.
- The gaps that keep the garden out, in the order to close them.

## 1. What went wrong

All are closed but for two limits: gap 1 for sketches only, since real evidence of a page still needs a person to sign in, and gap 6 only where the app says what kind of person is signed in.

Every row marked *seen* was reproduced on 17 December 2026 on a small app made for it: Next.js 16, Auth.js 5, three kinds of user, pages checked on the server in three ways. The rest are read from the code.

| # | Gap | What happens | How we know |
|---|---|---|---|
| 1 | **No sketch of a page checked on the server** | The stand-in is swapped in the browser (`context.route`), for a Vite app with a hook the scan knows. The server never sees it, so every page stays on "Went to /login instead" | Seen. The scan was also run on 28 local web apps: it found a hook it could stand in for in none of them |
| 2 | **The frame's first page loses its sign-in** | The frame sets a journey's cookies on the first *HTML* answer. A server that redirects has answered already, so a signed-in journey opens on the sign-in page. The second opening is right | Seen: `/candidates` → 307 → `/login`, and stayed there. `/dashboard` recovered, only because that app's sign-in page sends a signed-in user on |
| 3 | **Pages pictured with their data missing** | The writes guard drops every POST to the app. Server actions and server functions read through POST, so the page is marked observed with an error in it | Seen: "STATS FAILED". `"reads": ["POST /dashboard"]` fixes it, but nothing says so |
| 4 | **One journey for every kind of user** | There is one Member. A recruiter's session at a client's page shows "For clients only", and that counts as the page, opened | Seen |
| 5 | **A refusal has no reason** | Taking the browser's sign-in answers `took: false` whether there is none, it expired, or there is no page to judge it by. Only "turned off" is told apart | Seen |
| 6 | **The wrong person's sign-in is accepted** | A copy is judged by whether the address opens, not by who it is. A recruiter's was kept for the client | Seen |
| 7 | **A gate in plain words isn't known** | "Please log in to continue" counts as a page the Visitor can open. Only provider buttons in English are known, and the picture pass and the history each have their own list of sign-in addresses | Seen |
| 8 | **Signed-in users are missed in the code** | Member comes from `useSession`, `authClient`, `signInWithGoogle`. `supabase.auth`, Clerk, Auth.js on a server and an app's own session give none | Read; also in known issues |
| 9 | **Only one session endpoint is known** | `/api/auth/get-session` with `user.id` (Better Auth). Auth.js answers at `/api/auth/session`, often with no id, so those sign-ins are judged by the slower form check | Read |
| 10 | **A cookie renewed in the frame isn't kept** | Only `localStorage` is written back, so a rolling cookie session goes stale in the garden | Read |
| 11 | **The server may be elsewhere** | Several of the apps looked at keep their sign-in and database in another repository. The garden says nothing about it | Seen in the survey |
| 12 | **A sign-in is lost between `localhost` and `127.0.0.1`** | A browser keeps the two apart, and the garden opens the app at the name last used. A sign-in saved under the other one got nobody in. Closed: it is put at the name in use (`stateAt` in `src/signin.mjs`) | Seen on the lab |

Saved sign-ins do work with server-rendered pages: once signed in through the window (3.6 s), every page behind its sign-in opened. The main work is getting a sign-in for each kind of user, and saying what happened.

## 2. The tab

As built: users come first, each with a sentence on what the person building the app sees as them, the ways tried, the pages that show nothing and why, and those short of data. Then the app, then who the code tells apart. There is no **Next** and nothing to copy but the whole tab; the drawing below is the first plan.

**lunox** sits in the Dev panel's tab bar, apart from **tree** and **history**, at the right before **copy**. It shows only where the panel does: `VIBEGARDEN_DEVTOOLS=1`, from a checkout.

```
tree  history                                              lunox   copy
──────────────────────────────────────────────────────────────────────
APP
  framework   Next.js 16, App Router        package.json, app/
  rendered    on the server                 6 of 6 pages
  sign-in     Auth.js 5, JWT cookie         auth.ts
  checked     on the server: 4 pages        proxy.ts, 2 redirect()
              in the browser: 1 page        app/settings/page.tsx
  database    Postgres through Drizzle      db/index.ts
  backend     in this repository

USERS                          how it got in              pages
  Visitor                      needs no sign-in           3 of 6
▾ Recruiter · admin            saved sign-in, 2 h ago     5 of 6
    saved sign-in    got in      opened /dashboard         1.2 s
    session says     recruiter, admin
    data missing     /dashboard: POST /dashboard was dropped   copy fix
▸ Client · user                sketch only                 0 of 3
▸ Candidate · user             nothing got in              0 of 2

NEXT
  Client: sign in, or give it a dev sign-in               copy settings
```

- **App**: each line with where it was read. A line it can't settle says `unknown` and what it looked for, never a guess. A backend elsewhere says so: `another server, http://localhost:4000 (its code isn't here)`.
- **Users**: one row per journey: how the garden got in, and how many of that user's pages it opened. Opened, a row lists each way tried, in order, with its outcome, reason and time.
- **Next**: for each user with nothing that got in, the one thing to do, with the text to copy.
- **copy** copies the whole tab as text, like the other tabs.

**What it never shows or logs:** a cookie's or token's value, an email, an environment variable's value, a database address. Names only (`AUTH_SECRET is set`, `authjs.session-token`). The copied text follows the same rule, since it gets pasted into issues and chats.

## 3. Reading the app

A new `src/app-profile.mjs`, run when the tab is opened, so the garden never waits for it. It gives `lines`, each `{ id, label, value, where, sure }`, and `people`, the values a check compares with. It reports places as files and lines, not a count of pages.

| What | Read from | `sure` when |
|---|---|---|
| Framework | dependencies and the routes adapter that matched | both agree |
| Rendered | the framework and its config (`ssr: false`, `output: "export"`, SvelteKit's `ssr`), page by page where the code says (`"use client"` is still rendered on the server) | the config is a literal |
| Sign-in | dependencies, then the file that makes the client or handler: Auth.js, Better Auth, Clerk, Supabase, Firebase, Auth0, WorkOS, Cognito, `iron-session`, else the app's own (a cookie or bearer token read beside a user lookup) | a file calls it, not only a dependency |
| Checks | middleware or `proxy.ts` and its matcher, SvelteKit `hooks.server.ts`, `redirect()` in a layout, page or loader, a guard component around a route | it names the route |
| Database | dependencies and the file that opens it: Supabase, Prisma, Drizzle, Postgres, Mongo, MySQL, SQLite, Firestore, Convex | a file opens it |
| Backend | a dev proxy's target, an API address in the code | the address is a literal |

A dependency alone is not proof: in a monorepo it may belong to another app. A prototype that read dependencies alone was run on 16 local apps. Its answers looked right by eye. It left the sign-in blank for apps with their own session code or a server elsewhere, which is why the table reads files too.

## 4. Personas and roles

A **persona** is a kind of user, with pages of their own: recruiter, candidate, client. A **role** is a level inside one: admin, user. Today's journeys mix the two. A journey becomes one persona and one role, `recruiter-admin`, which still fits a journey's name (it is a host name and a file name too).

**Names alone can't find them.** The prototype looked for types and enums named `Role`, `Persona`, `Audience` and the like. It found the real ones, and also an avatar's states (`idle`, `listening`), a document's audience, a schema's column names and a repository's roles. So a list of names counts only when access depends on it:

1. **A guard around routes** compares it: `<RequireTenantAdmin>`, `if (s.user.persona !== "client") redirect(…)`, a middleware rule. This is the only evidence that adds a journey, and it also says which pages are theirs.
2. **The session's own type** holds it (`session.user.role: Role`). It names a role of a persona already found.
3. **An area of the address** (`/admin`), as today.

A list that fails all three is listed in the tab as *seen, not used*, so it can be confirmed.

- Persona or role: the values that split the pages into different sets are personas. The values that open more of the same set are roles.
- Roles kept as rows in a database can't be read from code. The tab says so: `roles are in the database (access_roles)`.
- Owner and collaborator stay contexts, as today.
- More than eight journeys: those with pages of their own first, the rest listed in the tab only.

**The app has the last word.** `people` in the app's Vibegarden settings replaces what was found, and the tab gives the found list as text to copy there:

```json
{ "settings": { "people": [
  { "persona": "recruiter", "role": "admin" },
  { "persona": "client", "opens": ["/client/**"] }
] } }
```

Vibegarden reads that file and never writes it.

## 5. Getting in

For each user, in this order, stopping at the first that gets in:

| | Way | Server pages | Counts as evidence |
|---|---|---|---|
| 1 | **Saved sign-in** | yes | yes |
| 2 | **The app's own dev sign-in** (new) | yes | yes |
| 3 | **This browser's sign-in**, copied as today | yes | yes |
| 4 | **The person signs in**, over the garden or in the window, as today | yes | yes |
| 5 | **Stand-in**, in the browser as today, or on the server (new) | yes, where built | no, a sketch |

### Who it is, not only that it opens

After any of 1 to 4, the garden asks the app who is signed in: the session endpoint (`/api/auth/session`, `/api/auth/get-session`), or the claims of a JWT the app keeps in the browser. It reads only the persona and the role.

- They match the user: kept.
- They name another user: not kept for this one. The tab says `this is a recruiter`, and it is offered to the recruiter instead.
- The app doesn't say: kept, as today. As built, nothing marks it unconfirmed yet ([known issues](../known-issues.md)).
- As built, this holds for this browser's sign-in and for one made in the window (`someoneElse` in `src/signin.mjs`), and the words under **Sign in** say whose it was. Only the app's own cookies are used to ask, since the window's browser also holds a provider's.

### The app's own dev sign-in

Some apps already have a door for development: a cookie with an email, an address that signs in as a test user. It is a real session, made by the app, so it works with any framework and any sign-in library. It also needs no person once it is set. The tab names one it finds in the code (`DEV_AUTH_…`, a route that answers only in development), and the person sets it:

```json
{ "persona": "recruiter", "role": "admin", "devSignin": { "open": "/dev/sign-in?as=recruiter-admin" } }
{ "persona": "client", "devSignin": { "cookie": "dev_user", "value": "client@example.test" } }
```

`open` is a GET on the app's own localhost address. Never a password, never a form filled in, never found and used without being set. For an app with no such door, **Next** gives a prompt for the person's coding agent to add one that exists only in development.

This changes [the sign-in rules](../sign-in-rules.md): "The person signs in, never the garden" gains "or the app does, through a dev sign-in the person set".

### A stand-in on the server

A spike got this working both ways it was tried. The app's import of its sign-in library is pointed at a wrapper, which answers with a stand-in user only to a request carrying a key made for that run. Everything else goes to the real library.

| | Next.js 16 with Auth.js | Vite's server rendering with `@supabase/ssr` |
|---|---|---|
| How | `turbopack.resolveAlias` | a Vite plugin's `resolveId`, server side only |
| Server page, `proxy.ts`, session endpoint | each rendered as the persona asked for | the page rendered |
| Wrong key, or none | the sign-in page | the sign-in page |
| What the data calls carried | the app's own database access | the anonymous key only |

The last row decides when it may run:

- **The stand-in adds no power** when data is read as the visitor: Supabase with the publishable key and no service key in the code. It runs by itself, as the browser's does.
- **The app's server would act on it** when the app reads its own database: Auth.js, Better Auth, Clerk with an ORM. A stand-in admin would be shown real rows of whatever database the dev server points at, and a page that saves while rendering would save. The guard can't stop that, since it happens on the server. It runs only with `"standIn": "server"` in settings, and the tab says why.

Always:

- The key is sent to the app's own address only (by a route, not `extraHTTPHeaders`, which sends it to every site a page calls).
- The wrapper exists only in the dev server, never in a build, and answers only on loopback.
- The picture is a sketch: pending, no leaves.
- It needs the Vite plugin or a line in `next.config`. A bare `vibegarden` beside an app can't do it, and the tab says so.

An app with its own session code has no library to wrap. It needs a dev sign-in or a real one.

**As built**, which replaces the setting above:

- The app's own code is edited as its dev server loads it: an import of Auth.js, Better Auth, Supabase or Clerk asks the stand-in first, and so does a function of the app's own that says who is signed in (`getCurrentUser`, `useSession`), answered from its TypeScript type. So an app with its own session code is covered too.
- The key travels in a cookie on the app's own address, set in the garden's browser alone, and is taken off before the app reads the request.
- It runs by itself for every app. What made it need a setting is held back instead: Postgres through `pg`, `postgres`, Drizzle or Prisma runs each request between BEGIN and ROLLBACK, Supabase's writes are answered and never sent, and a server whose database can do neither (MongoDB, MySQL, Neon, DynamoDB) is answered for only when that database is on this machine.
- What remains: a made-up admin is shown the rows of the database the dev server uses. They stay in pictures on this machine, and the words over such a page say it shows the data the app is running on.

Not chosen: **making a session cookie ourselves** with the app's secret. It would be a working credential for a made-up person, it needs the secret, and libraries that keep sessions in a database would need a row written.

## 6. The log

A log of its own (`createSigninLog` in `src/signin-report.mjs`): one row per way tried for a user, with its time, its outcome and why. The same answer again is counted on its row, since a browser offers its sign-in every few seconds. An outcome is one of:

`got in` · `none saved` · `none here` · `ran out` · `didn't get in` (with each page tried: `sent to /login`, `asked to sign in on the page`) · `turned off` · `no page to judge it by` · `closed before a sign-in` · `cancelled` · `forgotten` · `not possible here`

The reasons come from where they are decided: `take.mjs`, `signin.mjs`, `stand-in.mjs` (which returns why, in place of `null`), `frame.mjs`. Each request the guard dropped on a page is kept with its picture (`dropped`), and the row gives the `reads` line that would let it through; once it is in the settings, that page is taken again. Without the dev tools the log is `NO_SIGNIN_LOG` and costs nothing.

The tab reads it all from `GET /vibegarden/dev/app`, behind the panel's token.

### Starting again

**auth**, at the right of **reset vibegarden**, forgets the app's saved sign-ins, the sign-in window's Chrome profile and this log, with every picture and sketch but the Visitor's, then tries again from none. A waiting window is closed, and a sign-in being judged at that moment isn't kept. The tree, the Visitor's pictures and the history stay. A person still signed in to the app in this browser may have that sign-in taken again at once, as on a first run. **all** forgets the sign-ins too.

## 7. Phases

Each can be shipped alone.

1. **See it.** Built. `app-profile.mjs`, the sign-in log with its reasons, the tab. Nothing about signing in changes.
2. **Fix what is simply wrong.** Built. The frame's first page (send the saved cookies with the first request, and set them on a redirect too); one shared list of sign-in addresses and gate words; Member from the sign-in library found; Auth.js's session endpoint; a renewed cookie kept; dropped reads named on the page's row. Gaps 2, 3, 7 to 10.
3. **Personas.** Built, but for `people` in settings. Journeys from guards, `people` in settings, "who it is" after a sign-in, one sign-in kept for each. Gaps 4, 6.
4. **Dev sign-in.** Built 18 December 2026: the setting, the rule change, the prompt for an app without one, in the tab. Gap 1 for evidence.
5. **Server stand-in.** Built for Vite (SvelteKit among them) and Next.js 15 and 16, with both bundlers, and all the libraries named above. Gap 1 for sketches.

## 8. Tests

- Built: `test/apps/server.mjs`, a server-rendered app with three personas and two roles, its checks in a server hook, a layout and a page, and a read through POST. Its own server code runs through Vite, so CI installs no framework.
- What the tab says of small apps of each kind, in `test/app-profile.test.mjs`.
- The frame: the first page of a signed-in journey, where the app answers with a redirect.
- Each outcome in the log, made to happen once.
- Nothing secret in the tab, the log or the copied text: a run with marked values in cookies, storage and the environment, and a search for them in all three.
- Phase 3 changes which pages each journey opens in the app suite. Each change is reviewed and named in its commit.
- The server stand-in: a wrong key, no key, another host, and a production build.

## 9. Not known yet

- The server stand-in was tried on Next.js 16 with Auth.js and 15 with Better Auth and an edge middleware (Turbopack and webpack), SvelteKit and a React app with Supabase, and Drizzle and Prisma on a real Postgres. Not tried: Next.js 14, TanStack Start, React Router's framework mode, Nuxt. Clerk was tried later, on Next.js 16 with its servers answered on this machine (known issues).
- How often the guards in real apps name a persona plainly enough to read. Phase 1 lists them without using them, which will show it before phase 3 depends on it.

## 10. Decided

17 December 2026:

1. **The garden may use a dev sign-in the person set** (phase 4). [The sign-in rules](../sign-in-rules.md) change when it is built.
2. **A stand-in runs on the app's server by itself**, adapting to how the sign-in and the database are set up, so every page can be shown for every user. Agreed first as a setting of its own (`"standIn": "server"`), changed the same day.
3. **Resetting all forgets the saved sign-ins**, and **auth** forgets them alone.
4. **The tab is for seeing what the person building the app sees**, so it holds nothing to copy into a terminal or a settings file.
