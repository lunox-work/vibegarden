# Signing in on three Claude Code apps (2026-12-23)

Whether people are asked to sign in when they should be, and whether every page a sign-in can open is then opened: its picture and HTML saved, and its before and after made. On 0.6.11 and then on the fixes below. Accounts were made up, in apps on this Mac alone.

| App | Stack | Why it was picked |
|---|---|---|
| A tool library, written for this | Next.js 16, Better Auth, `node:sqlite`, 9 commits | the usual app made from nothing; Member and Admin |
| lapidare | Vite, React Router, Supabase (a local stand-in for its backend) | two kinds of user that don't see each other's pages; an account with no access |
| BetterShift | Next.js 16, Better Auth, better-sqlite3, 214 changes | refuses to be shown in a frame; packages that are compiled; a page that waits for its session |

## The ask

Asked only after a saved sign-in, this browser's and a demo login were tried, on all three. Where the demo login opened everything (the tool library, Member 5 of 5 and Admin 7 of 7) nothing asks but the demo login's own bar. Pages it couldn't open show the padlock and are counted.

- A wrong password: the app's own words, in the sheet, which stays open. Nothing is kept.
- An account with no access: the same, the app's own page saying so.
- An app that can't be shown in the sheet says "This sign-in can't be shown here." and offers a new tab, which closes itself once in.

## After signing in

| App, as whom | Opened | Not opened, and why |
|---|---|---|
| Tool library, Member | 9 of 9 | `/admin` pages are Admin's |
| Tool library, Admin | 11 of 11 | |
| lapidare, Nutri | 15 | 13 send a dietitian home (a patient's pages, `/login`); 4 `:id` pages have no address, with no record |
| lapidare, Paciente | 11 | 17 send a patient home; the same 4 |
| BetterShift, Member | 2 (`/`, `/profile`) | 3 send a signed-in user home; `/admin` pages are Admin's |

No picture was missing on disk. A garden started again kept every sign-in that was still good. A session that ran out (an hour, on lapidare) was said to have, and the ask came back.

Before and after: on the tool library every changed signed-in page of Member and Admin that has two sides now has them; a page with no earlier version is "new". On lapidare Nutri has 25 ready and Paciente 12. On BetterShift both sides of a change open as the person who signed in, 50 s after being asked for, with nothing else running.

## Fixed

- A page still loading when its time was up counted against the sign-in, which was thrown away. It is tried twice more first.
- A journey's pictures stopped at a minute though pages were still coming in. The minute now starts again with each page.
- The count led to a page covered by the app's own sign-in form, in the live frame, where an old sign-in had stopped working. The button under it couldn't be pressed.
- A second user on a demo login had no way to use this browser's sign-in. Both buttons are in the bar.
- Pages that are ways in (`/auth/callback`) or that only send a user on were counted as needing a sign-in.
- A session cookie named `__Secure-` or `__Host-` couldn't be given to a demo login.
- No before and after of a signed-in page was made on either Next.js app. Six causes:
  - an old version had no SQLite file (it now has a copy of its own);
  - a compiled package had no compiled file (copied from the packages installed now);
  - its settings named the running app's address, so it asked today's app who was signed in (they now name the version's);
  - a demo login that can't get into a version was tried first and used up the time;
  - the first request for a signed-in page is when the server builds it, and 12 s wasn't enough (the answer now has 30 s, the page 12 s after it);
  - a page empty until its session came was taken as blank (it is waited for, up to 20 s).
- A change to `/tools/:id` was given up for want of an address before the pictures had found one.
- Going from a demo login to a real sign-in didn't make the comparisons again.
- "It said: Environments: .env" was given as the error of a version that stopped.

## Not settled

- The Mac was busy with other work for most of this (a load of 20 to 120 on 8 cores), so timings say little. At that load BetterShift's before and after still ran past the 90 s limit.
- What is left open is in [known issues](../known-issues.md): a compiled package at another version, a sign-out hidden by another app's cookie, a page that sends everyone on, and the live frame of an app that names its own address.
- `vibegarden init` can't edit BetterShift's `next.config.ts` (it spreads another object) and prints only one of the two lines to add.
