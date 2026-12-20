# Pictures that keep up, and the bubble on every dev server

Status: built 14 December 2026, released in 0.6.0: all ten parts. A link from another journey gives its address in the next pass, which starts at once, not in the pass under way.
Since then: `test/host.test.mjs` and `test/init.test.mjs`, named under the tests below, don't exist. The host's checks and `init`'s are in `test/hosts.test.mjs`.

The aim: a live garden's pictures follow what the person sees in their app, and the bubble is on the app's pages whichever dev server serves them. It closes the picture and bubble gaps in [known issues](../known-issues.md): shared code that retakes no page, pattern pages pictured only by a link, a picture taken before a sign-in redirect, a bubble on Vite alone, and a monorepo's two output folders. Owner and Collaborator journeys stay unpictured: picturing them would rest on a guess about who owns a record.

## 1. Shared code retakes the pages it shows on

Today a page is pictured again when its own files, or the code behind it, changed after its picture (`changedAt` in `src/pictures.mjs`). A header or a layout belongs to no page, so its change retakes none.

`readChanges` (`src/last-change.mjs`) gains a third map, `shared`: route path → the newest change among the code a page shows but doesn't own, in a lastChange's shape. A page's shared code is:

- **what it reaches and others reach too**: files its own files import, directly or not, that another page also reaches (a card on two pages retakes those two);
- **the app's frame**: the files that import a page's own file, directly or not (`App.tsx`, `main.tsx`, a routes file), and every file they import that no page reaches (a layout, a header in it, providers, `index.css`), which every page shows;
- **its layouts by name**: Next.js `layout.*` and `template.*` in the page's folder or any folder above it under `app/`, `pages/_app.*` and `pages/_document.*` for every page of the pages router, React Router's and Remix's `app/root.*`, with what each imports that no page reaches;
- **the style config**: `tailwind.config.*` and `postcss.config.*` at the app's root, which every page shows.

A backend part's files (`src/behind.mjs`) are never shared code: they are the code behind. Times come from the same streamed `git log` and modified times as the rest, within the same 3 s, so a change made while no garden ran is caught on the next start.

`shared` is for pictures alone. It is not on the graph: "Changed 5 min ago" and **What changed** stay the page's own change and the code behind it. The garden keeps the map and `wantedPictures` takes it (`sharedAt`): a picture older than its page's shared change is wanted again. In a pass, the pages whose own code (or code behind) changed come first, then those wanted for shared code alone, so the page the person is working on is never behind a whole-app retake. The 60 pages a journey a pass and the four pages open at once still hold, and a change during a pass still queues one more pass.

## 2. A picture waits for a sign-in redirect

An app that checks its session after the first render sends a visitor to `/auth` a moment after the page went quiet, and the garden pictured the page before it left. Two checks:

- **Before the picture**: once quiet, the page is watched until at least 800 ms have passed since it loaded (`REDIRECT_WAIT_MS`), and the wait ends early when its main frame moves. A page that took longer than that to go quiet waits no more.
- **After the picture**: once its parts and links are read, the page's address is read again. When it is now another route, the result is `redirected` (with `signin` when a password field or a gate shows there), as if it had moved before the picture, and the picture and its parts are deleted.

The lab's earlier app (`/friends`, `/host-game`, `/my-games`) is the case. The SPA test app gets a page that sends a visitor to sign in 400 ms after it renders, expected pending for Visitor.

## 3. More addresses for pattern pages

A pattern page (`/events/:id`) is pictured only at a real address. Today that comes from a link on a page the same journey pictured, in the same pass, or from its own earlier picture. Two more sources:

**Across journeys.** A link found in one journey gives its address to the same pattern page in every other journey: `wantedPictures` takes the address of any journey's captured picture of that path, its own first, and a pass that gave a journey's link to a pattern page another journey had none for takes one more pass at once. (Sharing addresses between journeys inside one pass would keep a journey's browser open waiting on the others; the pass after costs a second.) Each journey opens it with its own sign-in, and what it sees there is its own evidence: Visitor may be stopped at sign-in where Member got in.

**The person's own browsing.** The bubble is on every page the person opens in their own browser. It sends the page's path (`location.pathname` alone: never the query or the hash, which can hold tokens) to `POST /vibegarden/seen`, when it loads and when the path changes (looked at every 2 s, and on `popstate`). The host:

- answers only the app's own origin with the token `status.json` carries as `seen: { url, header, token }` (header `x-vibegarden-seen`, a JSON body `{ path }` under 2 KB), as `signin/take` is guarded;
- matches the path against the routes (`routeResolver`), and keeps it only when it fills a pattern page that has no address in any journey: kept in `<out>/addresses.json` (route → the path, the newest kept), at most 200 routes;
- schedules a pass when it kept one.

`wantedPictures` takes these addresses after the captured pictures' and before one where a picture failed (a record since removed, perhaps). Never in a builder's preview, under automation, in the garden's live frame or in any frame, as the bubble's sign-in hand-over. Nothing is said: the page comes into leaf.

## 4. The bubble on every dev server

The bubble's script is one line, `<script src="/vibegarden/bubble.js" defer></script>`. It is put on the app's pages:

- **Vite with its own `index.html`**: as now, `transformIndexHtml`.
- **Vite with no `index.html` of its own** (SvelteKit, React Router framework mode): the plugin's middleware puts the line into HTML its server sends for a page (`injectBubble` in `src/host/inject.mjs`): a response to a `GET` whose `Content-Type` is `text/html`, held until its end and written with the line before the last `</body>` (else at the end) and its `Content-Length` corrected. A response already carrying the line, a compressed one, or one larger than 5 MB goes through untouched. Nuxt serves its pages outside Vite: there, the proxy does it.
- **The proxy** (a bare `vibegarden` beside the dev server): the same helper on the app's HTML pages it forwards, with the request's `Accept-Encoding` dropped for a request that accepts `text/html`, so the app answers it uncompressed. Never in the live frame's proxy.
- **Next.js App Router**: `vibegarden init` adds two lines to the root layout (`app/layout.tsx`, or `.jsx`, `.js`, under `src/` too):

  ```tsx
  import Script from "next/script";
  …
  {process.env.NODE_ENV === "development" && <Script src="/vibegarden/bubble.js" strategy="afterInteractive" />}
  ```

  the import after the last import, the element before the only `</body>`. A build leaves the element out. A layout that already loads `/vibegarden/bubble.js` is left alone; one with no single `</body>`, or already importing something else as `Script`, is left alone too, and init prints the two lines to add instead. The pages router (`pages/_app`) is not covered.

`init`'s edits grow by the root layout: the rule in `AGENTS.md` and the "init's edits" row of the words table say so.

## 5. One output folder in a monorepo

A bare `vibegarden` in `apps/web` named its output after the app's folder (`~/.vibegarden/web`), the hosts after the repository's (`~/.vibegarden/<repo>`). The CLI now takes the repository's (`appLocation`), as the hosts and saved sign-ins do, so it lays the dev server's pictures over its tree. `--out` still wins.

## 6. Svelte, Vue and Astro imports

Imports were read from script files only. A `.svelte` or `.vue` file's `<script>` blocks and an Astro file's frontmatter are read too, so what such a page imports is its own or shared code as for any page. SvelteKit's `$lib` and Nuxt's `~/` and `@/`, which the framework sets in a config it generates, resolve without the app's tsconfig naming them.

## 7. Addresses guessed from the code

A pattern page that no link, no browsing and no earlier picture gave an address gets up to three guesses (`addressesInCode`, `src/code-addresses.mjs`): quoted paths in the app's code that fit the pattern (`"/events/42"`), then content files in the route's folder (`content/blog/hello.md`, `src/content/blog/`, and a blog's `posts/` or `_posts/`, for `/blog/:slug`). One guess a pass, each once a journey. A guess that opens the page is a picture like any other, observed. One that doesn't is dropped: no failure, nothing on the ground, the page pending as before, and one more pass tries the next.

## 8. No wait where nothing can redirect

The 800 ms wait (part 2) is skipped for a page none of whose code can move the browser (`redirectFree`): its own files, what they reach, the app's frame and its layouts (part 1), with no `navigate(`, `<Navigate`, `redirect(`, `useNavigate(` or `useRouter(` (a router held, under any name), `pushState` or `replaceState` mentioned at all, `router.push` or `replace`, `history.push` or `replace`, `location.assign` or `replace`, `location.href =`, `goto(` or `navigateTo(`. The check after the picture still runs on every page.

## 9. A pages folder beside the app folder, and Nuxt

A Next app with an `app/` folder and pages in `pages/` gets a plain deferred script in `pages/_document` too, behind the same `NODE_ENV` check (next/script there runs before the page only). Where there is no `_document`, `init` writes Next's own with the line in it. A pages folder holding only `api/` gets nothing. Nuxt serves its pages itself: `init` changes nothing and says to run a bare `vibegarden`, whose proxy carries the bubble; it no longer asks for a `vite.config`.

## 10. An output folder per app

Two apps in one monorepo shared an output folder. An app below the root now has its own, `~/.vibegarden/<repo>-<its path with dashes>` (`shop-apps-web`), the app as the scan picks it, so the CLI and a host started at the root or in the app agree (`outFor` in `src/suite-paths.mjs`). Saved sign-ins stay per repository: a browser shares a localhost's cookies across ports. A monorepo app's pictures are taken again once, in the new folder.

## Words

| Where | Words |
|---|---|
| init's edits | "Added the Vibegarden bubble to app/layout.tsx" (and "to pages/_document.tsx"), "Wrote pages/_document.tsx with the Vibegarden bubble"; a layout it can't change safely: "Couldn't add the bubble to app/layout.tsx safely: <reason>. Add these two lines yourself:" and the two lines (for a _document, "Add this line yourself, just before </body>:"); Nuxt: "Nuxt serves <app>'s pages itself, so /vibegarden can't go in its dev server. Run `vibegarden` beside your dev server instead: it keeps the garden live, with the bubble on your app's pages." |

Nothing new on the garden: pages come into leaf, or stay pending with the reasons they have.

## Tests

- `test/last-change.test.mjs`: `shared` for a card on two pages, an `App.tsx` frame with its layout and CSS, a Next nested layout, the Tailwind config; never a backend part's file.
- `test/pictures.test.mjs` (or the garden's): `wantedPictures` with `sharedAt` and its order; an address from another journey's picture and from `addresses.json`.
- `test/e2e.test.mjs` or a browser test: a page that redirects 400 ms after render is `redirected`; a link in Member's pass fills Visitor's pattern page.
- `test/host.test.mjs`-style: `injectBubble` (end of body, no body, compressed, already there, `Content-Length`); the proxy puts the line on an HTML page and not on JSON; `POST /vibegarden/seen` refuses a wrong token, keeps a pattern address, ignores a plain route.
- `test/init.test.mjs` (`install.test.mjs`): the root layout edit, already there, can't edit.
- `test/cli.test.mjs`: the output folder in an app below the repository root.
- `npm run test:apps`: every app as before, the SPA app's new page pending for Visitor.
