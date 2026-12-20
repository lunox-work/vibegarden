# Run: the demo login on ten real repos, 2026-12-18

Ten public repositories, picked before any ran, tried with the demo login as a person would at a sync: start the app's dev server, start the garden, press only what it offers. The first pass was blind, at commit 8634ff7. The second pass came after the fixes below, and is no longer blind.

The fixes reached `main` on 20 December 2026, after each was checked against it and was still needed. Three changed on the way: hard links are for TanStack Start before 1.169 alone (a 57,000-file Lovable app takes about 8 s to place that way, and every other app runs on links, which take no time); a refusal is read only where a check of the role fails, not where something is missing or still loading; and "Sign in to leave a comment" is not an ask.

## Setup

- **The machine.** A throwaway Linux virtual machine on a Mac (Lima, Apple's Virtualization framework, Ubuntu 24.04, 4 cores, 10 GB). It shared no folder, key or sign-in with the Mac. The user that ran the repos could reach only its own loopback. Its one way out was a recording proxy that let reads through and refused anything else. That proxy itself couldn't reach the Mac or any private network. Only text and pictures came back out. The machine was deleted afterwards.
- **The pick.** Per stack, GitHub's code search put the candidates in a fixed hash order, and the first that met set rules was taken: public, not a fork or template, made in 2025 or later, pushed since July 2026 (Replit: in 2026), 5+ pages with one behind a sign-in, 5+ commits, under 200 MB, a `package.json` at the root, really made with the builder named (its bot in the history, a `.bolt` folder), and runnable on Node alone. Some rules were added while reading the candidates, before anything ran. None was swapped out.
- **Settings.** Four repos commit their public Supabase settings; their live backends got the visitor's reads and nothing else. The other six got made-up settings pointing at hosts that don't exist. The proxy answered for those hosts as a service answers a visitor: no rows, nobody signed in, and a Clerk script with nobody signed in. The Replit app ran against an empty local Postgres, reached by its Neon driver through a small local websocket bridge. At a sync the owner has real settings, so these runs are harder than that in one way (no real backend) and easier in another (no real data).
- **Checks.** A repo **passes** when visitor pages are pictured; signed-in pages open with the demo login after pressing only what the garden offers, judged by looking at the pictures; and one signed-in page compares before and after a small committed change (a heading's words), with the change outlined. It **asks** when the garden says plainly it needs a sign-in and offers Sign in. Anything else **fails**. Seconds are counted from the garden's start.

## Result

**First pass (blind): 5 pass, 1 asks for a sign-in, 4 fail. After the fixes: 8 pass, 1 asks, 1 fails.** The aim was 8 of 10 working, with the other two clearly asking for a sign-in.

| # | Stack | How the signed-in pages opened | First signed-in page | First pass | After fixes |
|---|---|---|---|---|---|
| 1 | Older Lovable (React + Vite), Supabase, its own auth context | Use a demo login, for Member and Admin | 11 s | pass | pass |
| 2 | Older Lovable, Supabase, 95 page files | Use a demo login, for Member and Admin | 16 s | pass | pass |
| 3 | Current Lovable (TanStack Start, Vite 7), Supabase | Use a demo login, then Open those pages too (a private copy) | 27 s | fail: both versions of a page blank | pass |
| 4 | Current Lovable (TanStack Start, Vite 8), Supabase | Use a demo login | 16 s | pass, though an admin-only page counted as Member's | pass, with Admin |
| 5 | Bolt, Supabase, a gate that asks in the page's place | — / Use a demo login | — / 47 s | fail: no Member, gated pages drawn as a visitor's | pass |
| 6 | Next.js 15, Supabase on the server (middleware), pnpm | Make a demo login (a private copy) | 39 s | fail: before and after never opened | pass |
| 7 | Next.js 16, Supabase on the server | Make a demo login | 36 s | pass, but a component's change named no page | pass |
| 8 | Firebase, React + Vite | Use a demo login | 13 s | pass | pass |
| 9 | Clerk 6, React + Vite | Admin's demo login stuck "still loading", then a plain ask | — | asks | asks |
| 10 | Replit: Express, passport sessions in Postgres, wouter | Use a demo login | 15 s | fail: before and after can't run the app's own server | fail |

Every garden settled within 4 minutes (the 95-page app at 193 s first, 235 s after); most took under 2. Across both passes, only reads left the machine. No request carrying the demo login reached any backend, real or made-up, and nothing tried to write. The only things the proxy refused were one app's Supabase realtime websockets.

## Fixes

Each comes with a test; `npm run test:demo` passed 21 of 21 after the first four, and the two demo apps added later pass with the rest.

- **A copy's packages are hard links.** Before and after, and the private copy, linked each of the app's packages from the app's own folder. TanStack Start before Vite 8 then 404s its client entry, so a page never starts (repo 3: both versions blank, `/analytics` blank in the copy). Hard links keep every path inside the copy (0.7 s for 32,000 files). Launchers in `.bin` and top-level records are copied, so nothing that writes over them in place can reach the app's own.
- **No pnpm install in a version's copy.** pnpm 12 checks a folder's packages before `pnpm run`. Under the copy's own home folder they always look moved, so it fetched them all, offline, until the 45 s ran out (repo 6). Worse, where it can reach the network, it rewrites the launchers through the links, into the app's own `node_modules`. They then point at a temporary folder that is later deleted. A by-hand reproduction during this run did exactly that to repo 6, which had to be reinstalled.
- **"Sign in to …" in a page's place is an ask, whatever word follows** (repo 5: "Sign in to personalise your view").
- **A refusal in the app's own words, any language.** The text the code returns under a check of the person's role (`if (!isAdmin) return …`) counts as a no (repo 4, in Italian; the test is in Portuguese). With Member refused, the garden also found Admin.
- **Next.js's `"@/*": ["./*"]` alias** led to `/`, so nothing imported through it was tied to its page (repo 7).
- **A visitor shown only a spinner** under the app's bar is marked as still waiting (repo 9).

## Still open

The first two and the waiting page are in [known issues](../known-issues.md). The other three were seen at commit 8634ff7 and haven't been tried again since:

- Clerk 6 loads `@clerk/ui` beside `clerk-js`, and the demo login stands in only for `clerk-js` (repo 9).
- Before and after need a `vite` or `next` dev script (repo 10).
- Two addresses drawing one page are taken for a wall when the scan doesn't know the page's component (repo 2: 14–15 real pages per person left pending).
- A job title can be taken for a role (repo 3's "Proposal manager").
- A visitor's waiting page is still drawn in leaf.
- Memory on a long history: the garden used 1.4 GB on repo 2's 1,533 commits, and its two comparison dev servers took about 0.5 GB each. The first try of repo 2 ran a 6 GB machine out of memory, so it was rerun with 10 GB.

Smaller things seen: a 3D scene still starting, and lists still loading, were pictured as the page (repos 4 and 7). A change in a wouter app was tied to its page, though the known issue says wouter routes aren't. A per-repo list of pictures, with what each shows, was kept outside the repository.
