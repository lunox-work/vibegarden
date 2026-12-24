# A second look at signing in (2026-12-24)

A fresh review of [the sign-in work](2026-12-23-claude-code-signin.md) before launch, on two of its apps: the tool library (Next.js, Better Auth, SQLite) and lapidare (Vite, Supabase answered by a stand-in on this Mac). Made-up accounts alone. Signing in, a wrong password, an account with no access, another account straight after, another after signing out, and a session that ran out were each done in the real viewer, at 1440, 1000 and 390 px, day and night.

## Found and fixed

- **One person's pages stood as another's.** Signed out and in as someone else, the tree kept every page the first account had opened, for good; changed straight over, for some 4 s. On Better Auth the first account's before and after was used again too. Each picture and comparison now keeps a print of whose sign-in it was taken with.
- **A second browser ended the first one's sign-in.** The garden open where nobody was signed in was heard as the person signing out.
- **An old version could open the person's own database**, where a setting names its SQLite file by its full path.
- **"10 pages need a sign-in" counted another user's pages**, and the demo login's "14 of 29 pages" with it (14 of 19 now).
- The demo login's bar covered the top of the tree; the sign-in opened off the tree's middle, half over that bar; the count ran out of the top bar while pictures were taken; nothing was said while a sign-in was checked.

## What a person waits for

On the tool library, from pressing the app's own **Sign in**. Before the fixes, once each; after them, with nothing else running, the sign-in was taken after 3.2 and 3.5 s and all 9 pages were open after 6.4 and 6.9 s, which is no real difference:

| | sign-in taken | first page | all 9 pages |
|---|---|---|---|
| nothing else running | 3.2 s | 4.7 s | 7.7 s |
| the garden still comparing old changes | 5.4 s | 9.5 s | 14.4 s |

The check itself is 1.4 s, most of it waiting for three pages to go quiet. Opening them side by side was slower (1.6 s), since the check ends at the first page that differs. Nothing there was worth cutting.

## Not tried

A real provider's sign-in (Google), Auth.js in a real app, and BetterShift's before and after near its 90 s limit.
