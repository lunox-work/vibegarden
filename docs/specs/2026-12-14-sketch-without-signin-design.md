# A sketch of a page without a sign-in

Status: built 14 December 2026, released in 0.6.0, except the `spa` app's change in Tests (`test/apps/` sketches nothing yet).
Since then: a sketch is kept under a key of its own, `sketch <journey> <path>` (section 4); a file outside the Vite root is not looked for (section 1); a pass sketches the pages a visitor can't open first, and starts one more pass when a journey comes to need a sign-in during it (section 3). On 17 December 2026 the [demo login](2026-12-17-demo-login-design.md) replaced how a sketch is answered (swapping the hook is now one way of several, and the app's own dev server [another](2026-12-17-lunox-tab-design.md#a-stand-in-on-the-server)), gave it links and parts, and let a person show a whole journey with it. The line over a page says whose data it shows.

The aim: a person sees what a signed-in user's pages look like before anyone signs in. Today a journey with no sign-in that gets in (`role.signin` is `none` or `out`) shows bare branches under a padlock until the person signs in. Most of what makes those pages, their components, layout and styles, is already in the code and the running dev server. Only the check of who is signed in stands between the garden's browser and the page.

A **sketch** is a picture of such a page, taken by the garden's own browser with the app's sign-in hook swapped for a stand-in that says someone is signed in. It shows the page as built, with none of the person's data. It is a guess, not evidence: the page stays pending.

## What a spike showed

Run on the lab's app (sign-in read from a hook in the app's own code, the role from its backend), against the lab's stand-in backend, behind `guardWrites`:

| Page | As | Landed | What the picture showed |
|---|---|---|---|
| A signed-in user's own page | user | itself | The whole page, with the stand-in's email and nothing saved |
| An area's dashboard | admin | itself | Its layout and tabs; the figures couldn't load (they come through POST functions, which the guard dropped) |
| An area's list | admin | itself | The whole table (the lab's stand-in backend hands rows to anyone; a backend with row rules would show it empty) |
| An area's other pages | admin | their own | The whole page |

Signed out, every one of these sends the browser to the sign-in page. The swap was done two ways with the same results: in a second Vite server's `resolveId`, and in the browser alone by answering the request for the hook's module (`context.route`). The second is the design.

## Scope

Vite apps whose sign-in check runs in the browser, in React: Lovable, Bolt and most Replit apps. A check on the server (Next.js `middleware.ts`, `redirect()` in a server layout, a dev server or proxy that answers with a redirect) never sends the page to the browser, so there is nothing to swap: those journeys keep today's padlock and **Sign in**, unchanged. Context journeys (owner, collaborator) are not sketched.

## 1. Finding the hook

`src/stand-in.mjs`, run with the scan (`readStandIn(ctx, sources)`), returns `{ file, url, exports, shape }` or null.

- A candidate is a source file that exports a function named `useAuth`, `useSession`, `useUser` or `useCurrentUser` and reads a sign-in source in the same file: `supabase.auth`, `onAuthStateChange`, `getSession(`, `@clerk/`, `firebase/auth`, `onAuthStateChanged`. More than one candidate: the one most page files import, then the first by path.
- `exports` are the file's exported names. The stand-in overrides the hook and any exported `*Provider` component; every other export is the real one.
- `shape` is what the hook returns, read from the code:
  - `object`: the hook returns `useContext(X)`, and `X` is made by `createContext({...})` in the file, or the provider passes `value={...}` or a `useMemo(() => ({...}))`. The keys of that object are kept.
  - `direct`: the hook returns a state that holds a session or a user (`useState` set from `getSession`, `getUser`, `onAuthStateChange`).
  - Anything else: null, and the app gets no sketches.
- `url` is the module's address in the dev server: `/` and the path from the app's folder, which is the Vite root. A hook in a file outside it (served at `/@fs/…`) is not looked for: the scan reads the app's folder alone.

The role values are read too (`roleValues`): the string literals compared with a `role` (`role === "admin"`, `role !== "admin"`) or in a type union on a key named `role`.

## 2. The stand-in module

`standInModule(standIn, journey)` returns the text of an ES module:

```js
export * from "<url>?vibegarden-real";
const user = { id: "00000000-0000-4000-8000-000000000000", email: "someone@example.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: { full_name: "Someone" }, created_at: "2026-01-01T00:00:00Z" };
const session = { user, access_token: "", token_type: "bearer" };
const value = { /* by shape */ };
export function useAuth() { return value; }
export function AuthProvider({ children }) { return children; }
```

An explicit export wins over `export *`, so the app's other exports from the file still work. It imports nothing, so it needs no address from Vite's dependency cache.

The value by shape:

- `object`: `user` and `currentUser` the user; `session` the session; `loading`, `isLoading`, `pending` false; `isSignedIn`, `isAuthenticated`, `signedIn` true; `role` the journey's role; a key the stand-in doesn't know keeps the value of `createContext`'s default when it is a literal, else undefined.
- `direct`: the session for `useSession`, the user for any other name.

The journey's role: the journey's name when it is one of the role values (Admin is `"admin"`); for Member, the one role value that isn't an area's name (`"user"`), else `"user"`. With no role values, no `role` key is set.

## 3. When it runs

In `takePictures`, for each account journey that needs a sign-in (`needsSignin(role)`), when the graph carries a stand-in and `VIBEGARDEN_SKETCH` is not `0`. That journey's context gets one more route, on the hook's module and only without `vibegarden-real` in its query (`?t=` and `?v=` stamps are matched alike):

```js
context.route((url) => url.pathname === standIn.url && !url.search.includes("vibegarden-real"),
  (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: standInModule(standIn, journey) }));
```

The pages wanted are the journey's own pending pages (`wantedSketches`), the ones a visitor can't open first, then the rest, after every real picture in the same pass, within the same limits (`PAGES_AT_ONCE`, `MAX_PICTURES`), behind `guardWrites` as every context is. The sketch context is a journey of its own in the pass: a journey whose sign-in ran out still has its real context beside it. A pattern page is opened at the address a picture of it in any journey was taken at, else at the first a sketch's link gives it. A sketch's page never shows its leaves coming in (`onTaking` isn't called for it): a sketch brings none.

A pass that ends with pages still to sketch that it didn't try (Member became a journey during it, when a visitor was sent to sign in) starts one more. A page tried, with or without a sketch, is tried again only once its code changes.

Once a journey has a sign-in that gets in, it is pictured for real and no sketch is taken. Its sketches are dropped from `pictures.json` with their files (`dropShots`) when the real picture of that page comes in.

## 4. What is kept

A sketch's result in `pictures.json`: `{ role, path, status: "sketch", at, url, screenshot, heading, summary }`, the file `shots/sketch-<journey>-<hash>-<stamp>-desktop.jpg`. No `links`, no `parts`, no `profiles`. It is kept under `sketchKey(role, path)`, `sketch <journey> <path>`, beside the journey's real picture of the page, never in its place: a journey whose sign-in ran out keeps its pages' "stopped at sign-in" entries, and `signinOf` reads those to say `out`. Had a sketch taken their key, the journey would read as `ok`, fail, and be sketched again, round and round.

- A page that still went elsewhere (a check on the server), showed a sign-in gate, failed or answered with an error keeps no sketch, and nothing is said: its entry has no `screenshot`, and a `reason` for the log.
- `applyPictures` never makes a page observed from a sketch: the page keeps its status, reason and `role.signin`, and gets `page.sketch = { screenshot, at, heading }`.
- A sketch draws no edge, gives no `reach` and counts for nothing in `brokenOf`: a page doesn't fall, stand or go in a pot because of one. `signinOf` ignores sketches.
- A saved file (`index.html`) carries `page.sketch` and its picture as it carries any picture.

## What a sketch can't show

A page whose data comes through a request the writes guard drops shows what the app shows while it waits or fails. A dashboard that reads its figures through a POST request sketches as its loading placeholders. That is the honest picture of the page as built with no data, and it stays so.

## 5. What a person sees

The tree doesn't change: the page is a bare branch, its label a little muted, under the padlock and **Sign in**, as now. The hover peek doesn't show a sketch.

Opening a pending page that has a sketch, its frame shows the sketch where a picture would be, with a line over it, and **Sign in** beside the line in a live garden. Details says the same line under the page's reason. A sketch is never shown in the live frame, which shows the app as the journey's real session does.

A new row for the words table in `AGENTS.md`:

| In the data | Shown as | Notes |
|---|---|---|
| a page's sketch (`page.sketch`) | "A sketch made without a sign-in: the page as built, with none of your data." over the picture, with **Sign in** beside it in a live garden; in Details under the page's reason; aria label of the picture "Sketch of Admin’s Dashboard" | A pending page of a journey that needs a sign-in, pictured by the garden's own browser with the app's sign-in check answered by Vibegarden. The page stays pending. The words "stand-in", "stub", "mock" and "fake" are not shown |

## 6. The rules this keeps

- **Evidence stays honest.** A sketch is inferred: it never marks a page observed, never puts leaves on the tree, never draws a vein, and says what it is wherever it is shown.
- **The person signs in, never the garden.** The garden doesn't sign in and types nothing into a sign-in. It holds no session: every request the page makes carries the app's public key with nothing behind it, so a backend answers as it answers a visitor. The stand-in lives only in the garden's own browser; the person's tabs, the live frame and the dev server never see it.
- **Local only, looks only, behind the writes guard.** Unchanged: the same guard drops every request that could save.
- **The tree's marks.** No new mark.

`VIBEGARDEN_SKETCH=0` turns sketches off, as `VIBEGARDEN_BORROW=0` turns off taking a sign-in.

## 7. Tests

- `test/stand-in.test.mjs`: a hook over a context (with `user`, `session`, `role`, `loading`, role values `admin` and `user`), the `spa` app's `useSession` (`direct`), a file that exports `useAuth` but reads no sign-in source (none), Clerk's `useUser` re-exported (none: nothing to override in the app's own code), a file outside the Vite root (`/@fs/`). `standInModule` for Member and Admin.
- `test/pictures.test.mjs`: a sketch result leaves its page pending with its reason, adds `page.sketch`, no edge and no reach; a journey with a sign-in takes no sketch; a real picture drops the page's sketch.
- `test/apps/spa.mjs`: today its client router (`spaFiles` in `test/apps/site.mjs`) reads the session from storage itself, and its `src/hooks/useSession.ts` is never run, so nothing could be sketched. The router is changed to ask the app's own hook module, which reads `supabase.auth`'s storage key, the way such an app does; its signed-in pages then sketch. Its expectations gain `sketched` per journey, and `test/apps/run.mjs` reports them beside opened, pending, fallen and potted. `next-saas` (a check on the server) and `monorepo` (a session from `fetch`, no sign-in source) sketch nothing, and their expectations say so.
- The lab (`npm run lab`, **reset vibegarden**, **all**): Admin's and Member's trees stay bare under their padlocks, and each of their pages opens on its sketch.
- `test/fixtures/sample-graph.mjs` and `sample-pictures.mjs`: an Admin page with a sketch, for `npm run preview`; a browser test checks the frame's line and that the tree has no leaves for it.
