# A demo login

Status: built 17 December 2026, released in 0.6.2.

Since then ([ten real repos](../runs/2026-12-18-ten-real-repos.md), in `main` from 20 December 2026): a copy's packages are hard links where the app's dev server needs them inside the copy (`src/place-packages.mjs`); a refusal is also known by the words the app's own code returns where a check of the person's role fails, in any language (`readRefusals` in `src/demo/read.mjs`); "Sign in to …" in a page's place is an ask whatever it is for, but for taking part in a page there to read; and a page of only a spinner is waiting.
Since then (18 December 2026, [a sign-in that holds](2026-12-18-sign-in-that-holds-design.md), D1): a journey whose sign-in ran out is shown with its demo login where one is ready, as one with none is, and its bar says the sign-in ran out (`role.ranOut`); its pages stay sketches, and a fresh sign-in takes its place.
Since then (19 December 2026, [a sign-in that holds](2026-12-18-sign-in-that-holds-design.md#e6-sessions-the-copy-can-sign-itself), E6): a copy makes more sessions with the secrets it chose, each a way a copy gets a made-up person in: `iron-session` (its cookie, sealed as iron-session seals it, under the name its options give), `authjs-token` (Auth.js's sealed token under the app's own cookie name too), `signed-token` (a token the app signs with jose or jsonwebtoken, its secret given the copy's own whatever the setting is called, as is every secret the code signs or seals a session with) and `clerk-key` (Clerk's real server helpers checking a token signed with the copy's own key, the copy making up a key for its pages where the app had none). Where the app reaches its Postgres through Neon's serverless driver, a copy's driver is a stand-in that reaches the copy's own database (`neon`). The Dev panel's copy step names the ones it made; a page any of them opened is a sketch, said as any demo login's.
Since then (19 December 2026, [a sign-in that holds](2026-12-18-sign-in-that-holds-design.md#f4-copies-where-nobody-signed-in), F4): a copy answers a Better Auth server in another repository itself, a new demo way (`better-auth-elsewhere`): the settings the app's client and server reach it by (`baseURL`, a fetch of `/get-session`) name the copy's own answering server, which says who is signed in by a session cookie the copy made for each made-up person, and answers an organization the client asks for. In a copy's own database each made-up person is also a member of one organization, team or workspace where a table joins people to one, the one the app's own seed made where it has a seed that writes only there; and a setting for the app's pages that its settings check won't start without is made up rather than left empty. Its pages stay sketches.
Since then (28 December 2026): a copy's own database has a few sample rows, so its lists are not empty ([sample rows in a copy's database](2026-12-28-copy-rows-design.md)).
Since then: a copy of the app, and a version of it in Changes, runs on a database of its own where the app's is Postgres or SQLite, made from that version's declarations with the made-up people and their sessions in it, so a server that looks the person up finds them ([D2](2026-12-18-sign-in-that-holds-design.md#d2-a-database-for-the-copy-of-the-app)); and a signed-in journey the person asked a copy for has its newest changes compared beforehand ([D4](2026-12-18-sign-in-that-holds-design.md#d4-before-and-after-behind-a-sign-in)). Also: the app's own dev server can answer too, as the way `server` ([how](2026-12-17-lunox-tab-design.md#a-stand-in-on-the-server)), so a page its server checks opens with no copy of the app where `vibegarden init` has been run. A copy is offered for what that leaves shut. The made-up person is then shown the data the dev server reads, so the words say "over the data your app is running on" (`appData`) and "none of your data" only where it is true. Each kind of user the code tells apart has a demo login of its own (`shapes.people`). The limits below on a session kept in the app's database, on GraphQL and on reads by POST hold for the browser's ways and a copy, not for this one. A ready demo login is now on with no click (`role.demo.auto`), after the browser's own sign-in had its try, and the ask over the tree waits while it is tried, saying "Opening Member’s pages…"; **Stop using it** keeps it off (a `.no-demo` mark beside the sign-ins), and the ask with **Use a demo login** comes back. A copy still runs only when asked for, and its versions in Changes only once the person presses **Make a demo login** there.
Since then (19 December 2026, [E5](2026-12-18-sign-in-that-holds-design.md#e5-the-garden-inside-the-copys-dev-server)): from a garden beside a Vite or Next.js app whose own server draws its pages, a demo login that got into none of a journey's pages says so and names `vibegarden init`, which puts the garden inside the app's dev server, where the `server` way can answer (`role.demo.init`).
Since then (20 December 2026, [still trying, again](../runs/2026-12-20-still-trying-again.md)): a new state, `none`: once Visitor's pictures are done, a demo login with no page it could be tried on (none of the journey's own pages has an address yet, those left are past the page limit, or a visitor opens them all) says so and why, rather than `trying` for ever. A page that comes to have an address is tried. Under a page limit, a page with no address holds no place, and one past it is not waited for, so what was tried is the verdict.
Since then (20 December 2026, [still trying, again](../runs/2026-12-20-still-trying-again.md#the-private-copy-that-was-never-done)): a journey whose lane stopped is `stuck`, not `trying` or `making`; and a session a copy signs or seals holds who the made-up person is alone, without their profile, where the whole would be longer than the 4096 characters a browser keeps in a cookie (a longer one is refused, and failed every page of that journey).
Since then (22 December 2026): a builder's preview takes a demo login with no click where the app's pages are drawn in the browser alone (`sketches: "browser"`, [run](../runs/2026-12-22-demo-login-in-a-preview.md)), and a user's newest changes are compared again once their demo login or sign-in gets in (`journeysIn` in `src/visual-history.mjs`).
Since then (23 December 2026, [run](../runs/2026-12-23-demo-login-kept-apart.md)): a builder's preview takes one on TanStack Start too (`previewTakes`), and there, and on a computer for those apps and the ones drawn in the browser alone, the app's own server is told nothing made up (`src/demo/apart.mjs`): the made-up cookies live in the page, never in the browser's store.
Since then (22 December 2026, [sample rows](../runs/2026-12-22-sample-rows.md)): on Supabase, a list that would be empty has three made-up rows, in two ways tried before the others, `samples` (`answers` with them) and `samples inside` (`inside` with them), where the app declares its tables and its pages are drawn in the browser. One that opened any page is tried first on each page, however many the others opened; a page that breaks on a row falls through to its lists empty.
Since then (23 December 2026): a GraphQL question is answered from the fields it asks for (`src/demo/graphql.mjs`): the person where it asks who is signed in, a value by each field's name and the app's types, and empty lists. One sent as a POST isn't passed on, since a POST may save, unless `settings.reads` names its address; there, and for one sent as a GET, what a visitor is told is kept; a mutation is dropped even there. And a POST `settings.reads` names goes on without the made-up token, as every other read does: it went with it before.

The aim: a person who can't or won't sign in still sees their app's signed-in pages, whatever kind of app it is. The ask over a journey that needs a sign-in offers two ways in: **Sign in**, the person's own account, and **Use a demo login**, a made-up account that exists in Vibegarden's own browser and nowhere else.

It builds on the [sketch](2026-12-14-sketch-without-signin-design.md) and replaces how a sketch is answered.

## Why the sketch wasn't enough

A sketch answered the app's `useAuth` hook with a stand-in that knew nine field names. On an app with many gated pages not one of them opened, for four separate reasons:

1. **The stand-in had no profile.** The app's guards read `profile`, a key the stand-in didn't know, so it was `undefined`.
2. **Redirects counted as pages.** Routes that are `<Navigate>` alone were opened, reported as stopped and drawn as pending pages.
3. **A sign-in was judged by redirects.** The pages a Member's sign-in was judged by were such routes, so no account could ever pass.
4. **Nothing noticed.** Every page landed in the same place and the garden said nothing about it.

## The idea: answer what the app asks

Swapping the app's hook means guessing the inside of the app. The app's questions to its sign-in service are a far smaller and better-known set. So the app's own code runs untouched, and Vibegarden's browser answers those questions itself:

- the session the sign-in library keeps in the browser (storage, cookies);
- who is signed in (Supabase's `/auth/v1/user`, Firebase's `accounts:lookup`, Clerk's script, Auth0's silent sign-in, `/api/auth/session`, the app's own `/api/me`…);
- the rows *about that person* (their profile, role, settings, plan), shaped by the app's own schema.

Swapping the hook stays as the second way in, for a provider this doesn't know and for an app whose own guards lose a race with its own profile.

## The same code gives the same account

No model is asked, nothing is random and no clock is read. `readShapes` reads what the app itself declares, best source first: Supabase's generated types, SQL migrations, Prisma, Drizzle, then TypeScript types, then the values the code compares a field with. `demoValue(name, type)` then gives each field one value by a fixed table: a role is the journey's, a flag that lets a person in (`onboarding_completed`, `is_verified`) is true, one that keeps them out (`is_banned`, `must_change_password`) is false, an end date is far off. The values are in one place and tested one by one.

What an app declares is often not enough, so two more readings fill the gaps. `src/demo/reads.mjs` notes each field the code reads off a thing and how (`.map` means a list, `toFixed` a number, `format(new Date(…))` a date). `src/demo/addresses.mjs` follows each address the app asks (`/api/dashboard`, a tRPC procedure, a Convex function) to what the code does with the answer, so an address with no declared type is answered with the fields its page reads. Lists are empty unless they are about the person (their roles, their workspaces), or stand on a record of theirs and the app sends away whoever has none (`preferences.goals.length > 0`). A plan is one the app names, the one with the most in it.

## Nothing is said to work until a page opened

Reading code can be wrong, so it is never the last word. For each journey the browser tries up to three of the pages a visitor is kept out of, in each of the ways below, and orders the ways by how many opened (ties by the order here). Each page is then tried in that order until one opens it at its own address.

1. `answers`: the app's questions answered, its code untouched.
2. `inside`: the same, going to the page from Home without leaving the app, as a click would: for a guard that looks before the person's profile has come.
3. `hook`: the app's sign-in hook answered too (a Vite app whose hook is recognised).
4. `soft`: a field missing from a made-up answer reads as an empty value that can be read further, and typed lists have one made-up row.
5. `declared`: `inside`, with nothing but what the app declares.
6. `fuller`: the last, with every flag the table doesn't know turned on.

`server` stands second where the app's server draws the pages, else just before `fuller`: the browser's answers, and the app's own dev server answering for the garden's requests alone. A page before or after a change can't use it, since it runs on a server of its own; one opened so here has its versions run with made-up settings, once the person uses the demo login.

A page someone was turned away from isn't tried in the ways that fill in more, and being told no ends it: the ways are for getting a page to draw, never for getting past a no.

A screen counts as the page only when it isn't one of these: a sign-in form or "Sign in to continue", an error (the dev server's, the app's, or a bare exception), a blank main part, the app's loading screen ("Setting the table…", with no title of the page's own), a refusal ("You don't have access"), an account on hold ("Waiting for approval"), or the same short screen at two unrelated addresses, whatever language it is in. A refusal is also known by the app's own names for those who run things ("Producers only"). A visitor who is only ever shown a spinner, or the app's error screen because its backend isn't running, has seen no page either: in an app with a sign-in, Member joins the tree all the same.

`role.demo.state` says where it stands:

| State | Meaning |
|---|---|
| `trying` | the browser is finding out |
| `ready` | it opened a page a visitor can't |
| `copy` | the app's own server keeps the pages shut; a copy of the app can be asked for |
| `making` | that copy is running |
| `stuck` | tried, and nothing opened; `why` says where it was sent. Also one whose lane stopped (after three failures, or too long), with nothing opened: nothing runs there again, here or in a copy, until the person tries it again, so it is never left `trying` or `making`; `why` is then why the lane stopped where no page was tried |
| `none` | there is no page to try it on; `why` says why |

The garden never shows a button for something it has not seen work, except `copy`, whose button says **Make a demo login** and what it will do. One that then opens nothing says so and leaves **Sign in**.

## Addresses that only lead on

A route that is nothing but `<Navigate>`, `redirect()` or `redirect:` is no page. `redirectTo` (`src/routes/code-routers.mjs`) reads them, `graph.redirects` lists them, and no sign-in is judged by one.

## Whoever runs things

An app may have pages for a manager and no `/admin` area to say so. When a demo login was turned away from a page no other account opened, and the code compares a role with someone who runs things, that person joins the tree under the app's own name for them (`bossOf`, `bossWanted`). They have a demo login of their own.

## An app whose server does the checking

Next.js middleware, server components and the like decide before the browser has a page, so there is nothing to answer in the browser. The person's running app is left alone: pressing **Make a demo login** copies the code to a private folder in the output folder, without its `.env` files or databases, links its packages, and starts the copy on a free port with made-up settings (`src/demo/copy.mjs`). Its sign-in service is a small local server that answers as above, and its session cookies are made with the copy's own made-up secrets: Supabase SSR, Auth.js (v4 and v5), Clerk and a token the app signs itself (jose, jsonwebtoken). The pages are pictured and the copy is stopped and deleted. It starts only when asked for, at most once a minute after that for changed pages. A copy that fails to start is tried once more, since a busy computer may only have been slow.

## Where the browser opens some pages and the server keeps others

Some apps check the sign-in in both places. Lovable's new apps (TanStack Start, since May 2026) let the browser decide who sees a page, but ask their own server for its data with the person's token, so a demo login opens the dashboard and is refused on the projects page. The journey is then `ready`, with `more`, the number of pages a copy may open. A page the app itself sent this person on from is not among them: that is the app's own no.

The bar says how many pages need the app's server and offers **Open those pages too**. Pressed, a copy runs for those pages alone and the others stay as the browser drew them. The choice is kept beside the demo login's. In a copy the app's own server is handed the made-up token, since that server was started to accept it; no other address is.

## Before and after a change

Each version of a page in Changes opens with a demo login made from that version's own code, in the way that opened the page for the garden, then in the ways that opened the journey's others (`demoWaysFor` in `src/garden.mjs`, three at most). Both sides always use the same way, so what differs is the change. A page whose demo login needed a copy runs its versions with the same made-up settings, from the worktree Changes uses, with the app's `.env` files and databases taken out first (`src/change-demo.mjs`), and only once the person has asked for a copy. A saved sign-in comes last, when a side still stops.

## What it knows

Answered in the browser: Supabase, Firebase (Auth and Firestore), Clerk, Auth0, Base44, Appwrite, PocketBase, Convex (Convex Auth, and with Clerk), Better Auth and Auth.js clients, tRPC, GraphQL (Apollo, urql or a `fetch` of the app's own), and an app's own API with a cookie or a token in storage, in React, Vue and Svelte apps.

## What it can't do

- **A session the app's server looks up in its own database** (Rails or Django sessions, a session of the app's own, express-session). There is nothing a made-up cookie could match. Since 18 December a copy of the app has a database of its own where the app's is Postgres or SQLite, with the made-up people in it and, for Better Auth, Auth.js with an adapter and Lucia, their sessions ([D2](2026-12-18-sign-in-that-holds-design.md#d2-a-database-for-the-copy-of-the-app)); in the browser's ways those still need **Sign in**.
- **Pages that need a real record.** `/orders/:id` is opened only when a page links to one, and lists are empty (but for Supabase's, which have sample rows: see Since then).
- **A Member is given no special permissions.** A page that asks for one (`invoices:read`) stays shut, as it would for a new account.
- **A page whose data is asked for with a POST.** Only reads reach a server, in a copy too.
- **GraphQL whose text the browser never sends** (Relay's stored documents, a `doc_id`): there is nothing to read a shape from. What a list would hold isn't known either: it is empty, as elsewhere.
- **An app whose hosted backend answers a visitor with an error on every page** may show its own error screen.

## What it may never do

- It holds no session. The browser takes its token off every request for data it sends on to a backend, which then answers as it answers a visitor. No real server accepts that token. A live socket to a backend is opened and left silent. The app's own dev server may see the made-up cookies when it serves a page, and may pass them to its sign-in service to check, which turns them down.
- It changes nothing. Every request but a read is answered or dropped in the browser.
- It never lets a Member into an Admin's pages: a question about a role is answered by the journey's role.
- It shows none of the person's data, and every picture made with it says it was.
- It creates no account anywhere.
- A real sign-in always wins: once one gets in, its pictures replace the demo login's.

## What the person sees

Over a journey that needs a sign-in: "Member’s pages need a sign-in.", **Sign in**, and **Use a demo login** over "A demo login is a made-up account. It shows your pages with none of your data, and changes nothing." Once used, the tree comes into leaf and a bar says "You’re seeing Member’s pages with a demo login: a made-up account, with none of your data." with **Sign in** and **Stop using it**, and **Open those pages too** where a copy may open the rest. Each page says it was opened with one. The words are in [Words people see](../words.md).

The choice is kept beside the saved sign-ins, so it holds the next time the garden opens. Pages stay pending in the evidence: a page opened with a demo login is `sketch`, never `captured`.

`VIBEGARDEN_SKETCH=0` turns all of it off.

## Tests

- `test/demo-login.test.mjs`: the fixed values, the readings and the rules, with no browser.
- `npm run test:demo` (`test/demo/`): small apps, one per sign-in service and pattern, each grown as a garden in a real browser. An app passes when every page its demo login should open did, and none it shouldn't.
