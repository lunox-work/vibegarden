# Account areas: an Admin's pages are on Admin's tree

Status: built 13 December 2026, released in 0.6.0. Changes [On the ground](2026-12-12-ground-design.md) for these pages, and adds to the journeys in [architecture](../architecture.md#journeys).

Since then (14 December 2026): an area's account is listed after the app's own accounts, and doesn't count as one when a visitor stopped at sign-in brings Member in. Before, an app with `/admin` and no sign-in code the scan knew had Admin alone, and this browser's sign-in went to Admin, judged by a member's pages.

Since then (14 December 2026): there is no Sitemap panel. The tree is the sitemap, its pages buttons and found by search, and a journey is picked by its tree in the garden and named in the trail of where you are.

## Why

In the lab's app, signed in as a plain member, `/admin` doesn't send the browser to sign in: the app shows its own "you aren't an admin" screen at that address. The garden took that screen for the page, pictured it, and, since nothing a member sees links to `/admin`, stood the whole Admin branch in a pot on Member's tree. The pot's card then offered to ask an agent for a link to the admin area for members. That's the wrong advice, and Who had no Admin to choose. Admin appeared there only once someone saved a sign-in named `admin`, which nothing on the tree offered.

The admin area isn't missing a link for members. It belongs to another kind of account, with a tree of its own.

## What it does

- **An area named for an account is that account's.** A page whose address starts with `/admin` (or `/administrator`, `/superadmin`, `/backoffice`, `/back-office`) is an Admin's; `/staff` a Staff's; `/moderator` a Moderator's (`areaOf` in `src/journeys.mjs`). Only the address's first part counts.
- **The account is a journey from the code.** The scan adds `admin` (kind `account`) when the app has such pages, after the other accounts and before the contexts. **Who** offers **Admin** before anyone signs in, and its pages wait for a sign-in as any signed-in journey's do, with **Sign in** in a live garden.
- **Its pages are in its journey alone** (`buildGraph`). Visitor's and Member's trees, Sitemaps and searches don't have them, so no browser opens them as anyone else, and a member's view of the app turning them away is never taken for the page. A picture taken before is left in `pictures.json` with no page to lay it on.
- **Admin's tree is the whole app as an admin sees it:** the admin area and every other page, since an admin uses the rest of the app too.

## Decisions

- **From the address, not from what the screen says.** A refusal screen has no shape the garden can trust across apps; an area's name is in the code and never changes with who looks.
- **Left out, not pending.** A first version kept the pages on Member's tree, pending, "For Admin only", with **See as Admin**. They aren't a member's pages, so they aren't a member's gap either: Who is where another account's tree is found.
- **A short list of words.** `admin` and its spellings, `staff`, `moderator`. A word that names a feature as often as an account (`dashboard`, `account`, `settings`) is left out.
- **Only when the account is a journey.** A page leaves the other journeys only when its account is among the graph's journeys, so no page is lost to a journey that isn't there.
