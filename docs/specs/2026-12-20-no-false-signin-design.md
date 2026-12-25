# No false sign-in: a user no page asks for is the same as Visitor

Status: built 20 December 2026, released in 0.6.10.
Since then: on 21 December the person chose to take such a user out of the viewer (`shownJourneys` in `src/viewer/core.js`): it has no person on the lawn, no journey to pick and no bare tree of its own, and the line over the lawn is gone: Visitor stands alone. The engine, the evidence and the CLI summary are as below. The same on 21 December for a declared page that shows a visitor the app's not-found page in its place (`if (!user) return <NotFound />`: `shownNotFound`): it joins Member and judges the sign-in too, which must open that page and not show the not-found page again (`notFound` in the sign-in's aim, `opensWith`). The matrix's `notfound` gate found it.
Since then: on 21 December a page that sends a visitor up to Home or above it (`if (!user) router.push("/")`: `sentHome` in `src/pictures.mjs`) is no longer "nothing asks" in an app with a sign-in page of its own: Member joins and keeps its ask, and this browser's sign-in is judged by opening that page (it must open the page itself and show more than the page the visitor was sent to). The sign-in matrix's `home` gate found it: such an app never had a sign-in taken with no click.

## Why

A newcomer ran the garden on an app made from a public admin template (TanStack Router, Vite, no SSR). Its pages sit under a `_authenticated` folder whose `route.tsx` only sets a layout: no `beforeLoad`, no redirect, no gate. Visitor opened all 22 pages. Even so, Member joined. Its journey said it needed a sign-in, and all 22 of its pages said "needs a sign-in". Its sign-in log showed why nothing could ever get in:

- saved: none saved;
- this browser: "no page has stopped a visitor at a sign-in yet" (`no-page`);
- demo login: "opened none of 1 pages", and that one page was `/sign-in-2`, judged "Sign-in gate".

The app has a second sign-in page, `/sign-in-2`. Its address is not quite `/sign-in`, so `SIGNIN_PATH` didn't match it. Visitor's picture of it showed a sign-in form at an address that wasn't a door, so it was marked as one that asks (`asks`). That is the only reason Member joined, and the only page its demo login was judged by. The person was asked to sign in to an app that asks nobody to. The history's comparisons already treat such a user as Visitor (`asVisitor` in `src/visual-history.mjs`).

The person decided: such a user stays in the picker, and its journey says it is the same as Visitor, with no false **Sign in**. If a page later stops a visitor, the ask comes back.

## What

### A. A sign-in page is never the page a sign-in is judged by

`DOOR_PAGE` in `src/signin-words.mjs` matches a page that is itself a way in, by its own address:

- a sign-in page, including another version of one: `/sign-in`, `/sign-in-2`, `/login-v2`, `/signin/basic`;
- a sign-up page;
- a forgotten or reset password;
- a one-time code, a second factor, a magic link, or an email to verify.

A page whose own address is one of these:

- never "asks" a visitor to sign in (`asksSignin`, `asksForSignin`, `stoppedOn`): what it shows is the page itself;
- is never among the pages a sign-in is judged by: the demo login's (`demoOf`), this browser's and a dev sign-in's (`borrowAim`), or those kept to be taken again (`keptFrom`);
- is never a sketch's "Sign-in gate";
- never makes Member join, even from an older picture that still says `asks` (`visitorAsked` in `src/pictures.mjs`);
- is never one of the app's doors that stand in front of other pages (`doors`): two sign-in pages showing the same form are two pages, not a gate.

`SIGNIN_PATH` itself is unchanged. It still says where a browser was *sent* (`/login`), and it still matches no longer word (`/login-help`).

### B. A user that comes only from a name is the same as Visitor

**Who.** The rule covers a signed-in user who has no saved sign-in, and whom neither the settings nor code that checks roles names. Concretely:

- Member, from code that uses a sign-in library;
- an account named for an area (`/admin`);
- Member joining because the app has a sign-in page of its own (`/sign-in`, `/login`) among its routes, the "folder name" case.

These users come only from a name in the code. Users named in the settings' `roles`, users with a saved sign-in or a dev sign-in set (`devSignin`), and users that `src/people.mjs` reads from role checks are left out. So is the user who runs things that a demo login found (`bossWanted`).

**When.** The rule applies once Visitor's pictures are done (Visitor's lane has ended, `firstLeafed` in `src/garden.mjs`; the tree is built again at that moment, `visitorLeafed`). It needs all of these:

- no Visitor picture was stopped at a sign-in (`stoppedAtSignin`) or asked for one on a page that isn't a door (`visitorAsked`);
- every page of the user's journey that has an address of its own, and isn't a door, has a Visitor picture that is final (not a failure still to be retried).

That last check keeps out an area's account (Admin): its area's pages are never Visitor's, so Visitor never opened them.

**What it does.**

- The role's sign-in is `role.signin = "visitor"`, and its state is "Same as Visitor". The plank names the user over that state ("Member" / "Same as Visitor"). The CLI summary says "Member: Same as Visitor".
- No **Sign in** card, no padlock, no greyed person.
- A line over the lawn, where a demo login's line stands: "No page of this app asks for a sign-in yet: Member sees what Visitor sees." It has no button.
- No demo login is tried or made for it (`demoOf`, `wantedSketches`). This browser's sign-in isn't taken for it with no click (`borrow.js`, `take.mjs`).
- Its lane opens nothing: with no sign-in, there is nothing to open its pages with.

**Evidence stays honest.** None of the user's pages is marked observed. Its journey's pages stay as found in the code (`source-only`, pending), with no picture and no sketch. Nothing of Visitor's is copied onto them. A pending page of the journey says under **Next:** "No page of this app asks for a sign-in yet. Switch to Visitor to see this page." The history's comparisons already open Visitor's page for such a user (`likeVisitor` in `src/visual-history.mjs` now counts `visitor` too). That is the same "drawn as Visitor's, never as the user's" pattern.

**Before Visitor's pictures are done.** Nothing changes: a user from the code that needs a sign-in has its ask, as before. A Member that would join only from a sign-in route doesn't join until then.

### C. A page that stops a visitor brings the ask back

The rule is worked out again on every build, from the pictures. Once a Visitor picture is stopped at a sign-in, or asks for one on a page that isn't a door, the user's sign-in is `none` again: **Sign in**, the padlock, the demo login and this browser's sign-in all come back. A journey left at rest ("done") because it was the same as Visitor is shown as needing a sign-in again (`restOf` in `src/garden.mjs` is asked afresh for a journey at rest).

## Words

New rows in [words](../words.md): "Same as Visitor" (the state), the line over the lawn, the pending page's **Next:** line, and the CLI summary's "Member: Same as Visitor".

## Not done

- Is the journey really the same? A signed-in person may see more on the same pages (a name in the header). Nothing here claims it was seen: the words say no page *asks* for a sign-in, and the pages stay pending.
- A `_authenticated` folder is still not read as a gate. Its `route.tsx` decides that, and a layout with no check is no gate.
