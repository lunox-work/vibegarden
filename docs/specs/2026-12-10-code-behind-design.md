# Code behind a page: backend changes on the tree, as a vein

Status: built 10 December 2026, released in 0.6.0. Verified on throwaway git repositories (a Vite app on Supabase with an Express server beside it, and a Next.js app with route handlers), and on the sample preview at 1440, 1000 and 390 px, day and night. Not yet tried on a real app with a backend: no such test app is checked out on the machine this was built on, and the local apps tried (three monorepos with guessed pages, one marketing site) have no backend in the app's folder.

Since then (12 December 2026): Details lost its tabs ([the stash](../../stash/README.md)); the change behind a page is on **What changed** in the box for the agent at the foot of a page's Details.

Since then (17 December 2026): the Details panel was removed; what changed on a page is its [History](2026-12-16-page-history-design.md).

Since then (23 December 2026, [every backend change says something](2026-12-23-backend-changes-design.md)): a page's calls are followed by name through the app's own shared code (`src/code-reach.mjs`), so one that asks `lib/api.ts` is tied to the address it asks for; each route of a one-file server is a part of its own there.

## Problem

An agent changes an API route, an edge function or a table, and the page that uses it looks untouched: its own files didn't change, so its **Last change** says nothing. The vibecoder only learns of the change when a test breaks. Backend changes need showing, in the same words and marks as a page's own change, without a second tree to learn.

## What was tried

Two looks were mocked up on the sample, both on the page's own wood and never as wood of their own:

- **A shadow**: the page's stretch casts a soft ink-blue shadow onto the paper. It was faint at the default zoom, looked like a bruise on dark wood, faded at night (nothing is darker than the night ground) and competed with the hovered section's shine. Dropped.
- **A vein**: a fine line of warm light inside the stretch. Legible day and night and at phone width, and "something running under the surface" reads as the backend. Kept.

The roots were ruled out: Traffic draws measured sources there.

## What a person sees

- **On the tree**, a thin gold vein runs inside the page's own stretch, from just above its collar to its tip, easing in and thinning out. It is gold so it never reads as the accent trail, nor as green or red.
  - In the change's first hour it is at full strength, and a bead of light rises along it once every 7 s, each page on its own beat so fresh pages don't pulse together. Never with reduced motion.
  - For the rest of the day it is fainter and still.
  - After a day it is gone at rest, as the last change's dot turns grey.
  - Never on a pending page: its dotted heart runs where the vein would, and pending pages stay muted.
  - It dims with the rest of the tree while another page is hovered.
- **On hover**, the lifted section draws the vein in place of the trail's inside line, at any age, so the path climbs to the cut face and the vein carries on inside. The peek adds "Code behind it" under the page's own lines, then "Changed 38 min ago" and who.
- **In Details**, the page's change card gains a second part under a hairline: "Code behind it changed 38 min ago", who, the commit's subject, "This page uses the send-magic-link function." and "In the code: supabase/functions/send-magic-link/index.ts". When the same commit changed the page too, who and what are said once, above. A page with only a backend change shows that part alone.
- **On the Agent tab**, **What changed** gains "Code behind it changed by Claude Code", newest first among the page's own change and the run.

The words "backend" and "vein" are never shown.

## Which backend code is a page's (`src/behind.mjs`)

Read from the code alone, beside the page's own change, with no browser and no network.

A **part** is one thing a page can call:

- `api`: Next.js route handlers (`app/**/route.*`, `pages/api/**`), Vercel's `api/` folder, and routes declared on an Express, Hono or Fastify app or router (`router.get("/posts", …)` in a file that loads one of them). A router mounted under a prefix (`app.use("/api", router)`) matches the end of a path, but only for a pattern with a fixed segment.
- `function`: a Supabase edge function (`supabase/functions/<name>/`, without `_shared`), or a database function created in a migration and called with `.rpc("name")`.
- `table`: a table a migration creates, alters, or puts a policy, trigger or index on.

A part's files are its own (the route file, the function's folder, the migrations about that table) plus what only it imports. A file two parts share, or that any page reaches, belongs to none: one server file declaring every route, or a first migration that makes every table, would otherwise light every page at once. The import walk stops at another part's own file, so a server's main file that mounts every router doesn't take the routers' files.

A page **uses** a part when the page's own files (the files Last change dates) spell it:

- a string or template naming an address: `"/api/plans"`, `` `/api/projects/${id}/runs` ``, `` `${API}/api/posts?limit=5` ``. A `${…}` matches only a parameter.
- `functions.invoke("name")`, or `/functions/v1/name` in a string
- `.from("table")`, but not `storage.from("bucket")`
- `.rpc("name")`

Calls in shared files (an API client every page imports) count for no page, as a shared file's change does.

The page's `behind` is the newest change among the parts it uses, dated as its own files are: a file not committed takes its modified time, any other its last commit, in the same single `git log`.

## Data

A page node may carry `behind: { at, file, files, commit?, subject?, by?, url?, uncommitted?, through: { kind, name } }`, the same shape as `lastChange` plus the part it came through.

## Not done

- **Requests the browser saw.** The crawl could record each page's fetch and XHR requests and match them to parts too. That would catch calls made from shared code and from libraries. It needs the crawl to keep them per page and the live garden to read them from the last run.
- **Backends outside the app's folder**, such as a monorepo's `apps/api`, or a `supabase/` folder at the repository root.
- **A change behind no page**: a webhook, a scheduled job, or a table no page reads. It is dated nowhere. A counted line in the footer was considered and left out to keep the first version quiet.
