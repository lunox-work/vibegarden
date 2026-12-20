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
