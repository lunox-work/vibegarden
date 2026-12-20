# Run: the apps whose users were "still trying", again, 2026-12-20

[The sign-in run of 20 December](2026-12-20-sign-in-almost-always.md) counted `still-trying` as the largest reason nothing got in: 15 users on 13 apps at tier 1, most of them Next.js with Better Auth, Auth.js or Clerk. Its first "to fix next" asked whether a demo login needs its own time, or the corpus should wait for it.

## What the harness did

Most of those apps finished in 25 to 47 s, far inside the 180 s deadline. `tryApp` (`test/corpus/open.mjs`) waited for the garden to be quiet, then gave a demo login still being tried three more quiet spells of about 3 s each. A demo login waiting on Visitor's pictures, or still deciding, leaves the garden quiet, so those spells ended at once and the user was recorded mid-way. The harness now waits while any demo login is being tried or its copy made, up to the deadline.

## The 13 apps again

Run one at a time (`--jobs 1 --lean`) with `vibegarden init`, at a load between 1.3 and 4, on `main` at `8de4df8`.

| Apps | Users | Now | What it was |
|---|---|---|---|
| 9 | 9 | `nothing-behind-a-check` | No page stopped a visitor. Each user is the same as Visitor for now, and no demo login has anything to prove. Not a sign-in that failed |
| 2 | 3 | demo login still trying at the deadline (231 s, 260 s) | The demo login had opened 0 of 10 to 12 pages after four minutes. A Next.js app with Better Auth and two roles, and one with its own token |
| 2 | 6 | demo login never started | Visitor's pictures were done and nothing had stopped a visitor, but the users still need a sign-in and no demo login was made for them (`role.demo` stays null). The report says "waiting for the app and its pictures" with no end. A Next.js app with Firebase and two roles, and one with Better Auth and four |

## What this changes

- The Auth.js, Clerk and Better Auth cells were not low because demo logins ran out of time: on 9 of these 13 apps there was no gate to get past.
- Two real faults are left, both in the product rather than the harness:
  1. A user who still needs a sign-in on an app where no opened page stops a visitor gets no demo login and is said to be waiting for ever. It should either be the same as Visitor (as `likeVisitorOf` makes loose users) or say why no demo login is tried.
  2. On two apps a demo login opens nothing in four minutes. Its tries need to be read one by one.

## The demo login that never started, found

Run again one at a time (`--jobs 1`, the garden inside the dev server, 12 pages a journey) on `main` at `e58a6f9`, then with the fix.

`role.demo` was set all along, as `trying` with nothing tried: the report says "waiting for the app and its pictures" for that too. Two things kept it there.

- **A page with no address took a place under the page limit.** A journey's sketches put the pages a visitor can't open first, and on the Next.js app with Better Auth all 28 of them were `/:locale/…` patterns that no picture had an address for. The first 12, all without an address, filled the journey's 12 places, so its lane had nothing it could open and never ran. A page with no address now holds no place, and comes after those that have one.
- **Nothing said when there was nothing left to try.** On the Next.js app with Firebase, each user's 12 sketches were all sent to `/login`, but the rest of its pages with an address of their own were past the limit, so the demo login waited for them for ever. A page past the limit is no longer waited for: what was tried is the verdict. And once Visitor's pictures are done, a demo login with no page to try it on is `none`, with why ("no page of theirs has an address to open yet", "the pages left are past the journey's page limit", "a visitor opens every page of theirs"): the sign-in log says `nothing to try it on`, reason `nothing-to-try`, and the ask is **Sign in** alone.

The users weren't the same as Visitor because the rule doesn't cover them: all four users of the Better Auth app come from code that checks roles or plans, and on the Firebase app Visitor was stopped at `/login` on all 12 of its pages (the table above was wrong to count it among the apps where nothing stopped a visitor).

| App | Before | After |
|---|---|---|
| Next.js 16, Better Auth, Drizzle/Postgres, 4 users | 4 × `still-trying` (demo login never started), 49 s | each user's demo login tried and in use: it opened 12 or 13 pages and 1 of the 27 a visitor doesn't open; 71 s |
| Next.js with Firebase, 2 users | 2 × `still-trying` (12 of 41 tried, all sent to `/login`), 106 s | 2 × `needs-copy`: the app's server keeps it out; the private copy the harness then asks for was still being made at the deadline (191 s, late) |

### Still to look at

- The one page that made the Better Auth app's demo login ready is `/:locale`, at an address a sketch led to. Visitor never opened that page: its guess for it, `/ai`, was sent to sign-in and dropped. So it may be a page anyone can open. A page should count for a demo login only where Visitor tried it at an address that exists.
- On the same app every guess Visitor was sent to sign-in from (`/en/dashboard`, `/en/projects`, the `/en/admin/…` pages and others) is dropped without a trace (pictures design, section 7). That is why the run says "nothing behind a check" though 40 of its 41 pages are behind one, and why no signed-in page had an address of its own.
- The Firebase app's private copy didn't finish in the deadline.
