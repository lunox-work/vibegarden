# Run: Vibegarden on thirteen Lovable apps, 2026-12-18 and 19

Status: done on 2026-12-19, with fixes released in 0.6.3 to 0.6.8. Thirteen apps: the first ten, and three more added on 12-19 (a portfolio, an AI chat app, a booking app).

## Question

The user is a vibecoder with an existing Lovable project who adds the Vibegarden skill. What is that like for them? Can they reach every Vibegarden feature without leaving Lovable, without a terminal, and without being told how?

1. Get a garden from a plain request.
2. See every page, with a picture of each.
3. Move around the tree and the history.
4. See what their agent did for each prompt, past and present.
5. Understand their codebase better.
6. Edit a page.
7. See exactly what each prompt changed, before and after.

## The journey under test

Each app is a Lovable project that already has a history of prompts, standing in for "their existing project". The vibecoder's steps, in their own words:

| Step | What they type or do | What should happen |
|---|---|---|
| J1. Install | Import the skill once (Settings → Skills → Import → GitHub folder) | The skill is listed |
| J2. Ask | "Show me my app's pages as a Vibegarden" (no `/vibegarden`) | The skill loads, says what will change, asks |
| J3. Agree | Click "Yes" | Small, correct edits; the app's preview still works |
| J4. Open | Click the link Lovable gives, or the bubble on the preview | The garden opens |
| J5. Look around | Hover pages, follow route lines, switch Person, search, night mode | Every page is there; pictures; route lines |
| J6. History | Open Changes, scroll back to the first prompt | Every prompt they typed, what the agent did, and the pages it touched |
| J7. Before and after | Click a page under an old change, then under the latest one | That page before and after, with the differences outlined |
| J8. Codebase | Open Details on a page | Where it is in the code, what's behind it, what changed |
| J9. Edit | Edit page, then click parts, write notes, Copy request, paste into Lovable's chat | Lovable makes the change; the garden shows it under Changes, before and after |
| J10. Ask about changes | "What did you change in my last prompt?" / "Show me the pricing page before and after" | The skill answers from the garden |

## Features, and what the pilot showed in Lovable

Pilot: #3, our landing page (1 page, Vite + React Router, 7 months of Lovable history).

| Feature | In Lovable's preview (pilot) | Why |
|---|---|---|
| Skill loads from a plain request | 🟢 yes | The "Use when…" description (PR #35) |
| Asks before editing | 🟢 yes, with a yes/no question | builders.md step 1 |
| Edits | 🟢 a devDependency, plus the Vite plugin in development only. 🟡 also wrote `AGENTS.md` on its own | |
| Opening the garden | 🔴 the link Lovable gives (`id-preview--….lovable.app/vibegarden`) shows the app's 404 in a new tab. It works only when you type `/vibegarden` into the editor preview's address bar | Unknown. Maybe the direct address serves a build, or the bubble/link needs Lovable's sign-in bridge |
| Bubble on the app's pages | 🟢 shows (the leaf, bottom right) | |
| Tree and pages | 🟢 1 of 1 page | |
| Pictures | 🔴 none: the tree has no leaves | By design, preview mode never opens a browser |
| Change history | 🟢 Lovable's commits by day, with the pages each touched, and times from git | Lovable's sandbox has git |
| Their prompts | 🔴 not shown: Changes shows Lovable's summaries ("Linked all CTA buttons to app"), not what they typed ("Link all CTA… to app.otehub.com") | Prompts come from Claude Code sessions on a computer; Lovable's prompts need its MCP server (known issue) |
| Before and after | 🔴 none: an opened page says "Pending: found in the code, never opened. Next: Start your dev server…", which a vibecoder can't act on, and they're already in the running dev server | Preview mode takes no pictures and has no live frame |
| Details: code and what changed | 🟢 file and line, what changed, commit. 🟡 the change is called "Changes" (Lovable's raw subject) here, while the list calls it by its summary | |
| Edit page → Copy request | not tried yet. It needs a picture or a live page to click on, so probably 🔴 | |
| Type a prompt in the garden | 🔴 "Coming soon" | |

The pilot's answer: today a vibecoder in Lovable gets the tree, the commit history and where things are in the code. They can't get the parts that make Vibegarden what it is: pictures, their own prompts, before and after, and Edit page. The other nine apps should measure how consistently the working parts work across real apps, and turn each gap into a concrete fix.

## Two lanes

### Lane A: the journey in Lovable (primary)

I play the vibecoder in Chrome through the extension, without a terminal. Steps J1–J10 are scored 🟢/🟡/🔴 for each app, with screenshots of each step on the Notion page (Vibegarden lovable tests).

- **Full journey (J1–J10)** on 4 apps: #3 (pilot), one template (#1), the largest plain app (#5), and the newest scaffold (#10).
- **Short journey (J1–J5, J8)** on the other 6: does it install cleanly, and is the tree right across scaffolds and sizes?
- **Credits:** the pilot cost 1.10. The full journey is about 6 prompts per app and the short one about 2, so roughly 40 credits in all, plus about 1 for each outside app's blank project.

### Lane B: "I want the pictures" (the skill's own way out)

The skill tells Lovable users that pictures need the project on a computer: GitHub sync, `npm install`, then `npx vibegarden`. Lane B follows that as a vibecoder would:

- How many steps? What does the user need (Node, git, a terminal)?
- Where would they get stuck?
- Once it runs: do J5–J9 work at full strength, meaning pictures, before and after, Edit page, and prompts? On a computer, prompts mean Claude Code's, not Lovable's.

Lane B also measures the engine across the ten apps: is the tree right, are the pictures taken, are pages behind sign-in honestly pending? It runs from this checkout (main), using a script under the ignored `lab/lovable-ten/`.

## The ten

| # | App | Kind | Stack | Routes | Sign-in | Way in | Journey |
|---|---|---|---|---|---|---|---|
| 3 | Our landing page (remix) | One-page marketing | Vite + RR, 2026 | 1 | none | Remix | Full (pilot) |
| 1 | Lovable template: a store | Shop | Current (TanStack) | ~5 | none | Use template | Full |
| 2 | Lovable template: a dashboard | Dashboard | Current | ~5–10 | none | Use template | Short |
| 4 | [openlakehouse-io](https://github.com/open-lakehouse/openlakehouse-io) | Marketing + blog | Vite + RR6, routes in `AppRoutes.tsx` | 33 | none | Blank project + push | Short |
| 5 | [kasirgratisan](https://github.com/jipraks/kasirgratisan) | Point-of-sale dashboard | Vite + RR6, nested | 30 | none | Blank project + push | Full |
| 6 | [global-goods-atlas-explorer](https://github.com/carlsbox/global-goods-atlas-explorer) | Reference site on public Supabase | Vite + RR6, lazy, 790 Lovable commits | ~15 | none | Blank project + push | Short |
| 7 | [ultra-tool-works-70](https://github.com/hamzasaab786/ultra-tool-works-70) | Tool suite (stress) | Vite + RR6, lazy | 146 | optional | Blank project + push | Short |
| 8 | [serpent-chompy](https://github.com/stormwild/serpent-chompy) | Game | Vite + RR6 | 2 | none | Blank project + push | Short |
| 9 | [Recall](https://github.com/code3reaper/Recall) | Supabase sign-in | Vite + RR6, `ProtectedRoute` | 7 | Supabase | Blank project + push | Short |
| 10 | [queer-game-vault](https://github.com/Mike-Demo/queer-game-vault) | Today's scaffold, `_authenticated/` | TanStack Start | ~20 | Supabase | Blank project + push | Full |

An outside app gets in like this: create a blank Lovable project, connect it to GitHub (which creates a private repo), push the app's history to that repo's main, and let Lovable pull it in. Its Lovable commits then read as history. Each repo keeps its LICENSE (all MIT or Apache-2.0) and stays private. For the sign-in apps, the first pass covers the Visitor journey only: are gated pages pending with an honest reason? Setting up test accounts waits for a yes.

## Getting the apps in (done)

All ten are Lovable projects named "VG test 01" to "VG test 10", each synced to a private `roshan7058/vg-test-…` repo. No credits were spent.

- **Templates (#1, #2):** Remix, which needs the template's responsibility box ticked. A remixed template brings 3–4 commits and no prompt history. The store (#1) is Vite + React Router. The dashboard (#2) is TanStack Start with Lovable Cloud.
- **Outside apps:** remix a project on the same scaffold without its history, connect it to GitHub, then force-push the outside app's history to main. Lovable asks "A push to your repository replaced your Lovable work". **Keep repository version** runs the pushed app, sometimes after "Update preview" or a preview reload.
  - A TanStack Start app pushed onto a Vite project shows `index.html not found` until the preview reloads. After that it runs.
  - #9 and #10 had their committed Supabase keys replaced by placeholders in one extra commit before the push.

## Trees from the code (Lane B, static, main)

`vibegarden --json --no-open` in each repo with no dev server, so every page is pending:

| # | Pages | Right? |
|---|---|---|
| 1 | 6 | 🟢 |
| 2 | 1 real page, plus `/api/commentary`, `/api/scenario` and `/sitemap.xml`, each under Visitor and under a Signed-in journey | 🔴 non-pages drawn as pages; a sign-in journey for an app without one |
| 4 | 31 of 33 routes | 🟢 (the other two are the catch-all and a redirect) |
| 5 | 28, under Visitor and under Owner | 🟡 Owner comes from the app's local PIN roles |
| 6 | 13 of 16 | 🟢 |
| 7 | 145, under two journeys | 🟡 Lovable's `/.lovable/oauth/consent` is drawn as a page |
| 8 | 1 | 🟢 |
| 9 | 6, under two journeys | 🟢 |
| 10 | 36, under two journeys; 13 aren't pages | 🔴 `/api/*`, `/llms.txt`, `/llms-full.txt`, `/openapi.json`, `/sitemap.xml`, `/.well-known/*` and Lovable's `[__mockup].preview.$` / `[__component].preview.$` (as `/preview/:splat*`) |

On Lovable's current scaffold, TanStack server routes and Lovable's own route files need filtering out of the tree.

## The three added on 12-19

| # | App | Kind | Stack | Pages | Sign-in |
|---|---|---|---|---|---|
| 11 | [Portfolio-Pessoal-1](https://github.com/MargareteSM/Portfolio-Pessoal-1) | Personal portfolio, 78 Lovable commits | TanStack Start, its one page a server route serving static HTML | 1 | none |
| 12 | [fireside-ai](https://github.com/tahsan2544/fireside-ai) | AI chat app, 99 Lovable commits | TanStack Start + Supabase, `_authenticated/` | 16 | Supabase |
| 13 | [retroplay-booking](https://github.com/wagnercampos5/retroplay-booking) | Booking app | TanStack Start + Supabase | 2 | Supabase (admin) |

All MIT. #12 and #13 got placeholder Supabase values in one extra commit, as #9 and #10 did.

## What 0.6.2 lacked in Lovable, and the fixes

1. **No pictures, no before and after (fixed in 0.6.3).** Lovable's sandbox, where the preview's dev server runs, has Chromium (`/usr/bin/chromium` and Playwright's browsers), Node 24, git, 8 cores and 32 GB, and Playwright opened the app at `localhost:8080` there. Preview mode had switched pictures and the visual history off. A preview garden now pictures Visitor's pages in the sandbox and compares versions there.
2. **Changes stayed empty (fixed in 0.6.4).** Lovable keeps a project's packages above it (`/node_modules` beside `/dev-server`); the project's own `node_modules` holds only Vite's `.vite` cache. Copies of older versions linked that, found no `vite`, and every change was "compared" with nothing to show. Copies now link the `node_modules` the app resolves from. And every commit before Vibegarden was added "needed packages" (the lockfile changed), while installing in Lovable's sandbox restarts its dev server: a version that differs only by dev tools added since (`vibegarden`, `lovable-tagger`, `@lovable.dev/*`) now runs on the packages installed now. Reproduced on this Mac with #1's own repository and `node_modules` one folder up.
3. **`/vibegarden` showed the app's 404 (fixed in 0.6.5).** Lovable's preview page picker (and the editor link `?preview-path=/vibegarden`) moves the app there without loading it, so React Router drew its not-found page, on about half the projects. The bubble now loads such a page whole. That covers the running app only: the 404s left after 0.6.5 were Lovable's saved build (see "Why `/vibegarden` still showed a 404" below).
4. **The tree on Lovable's current scaffold (fixed in 0.6.3 and 0.6.4).** TanStack server routes that serve a file or an endpoint, Lovable's `__mockup`/`__component` routes and hidden folders are no pages; a server route serving a page's HTML (#11's static site at `/`) still is; Lovable Cloud's generated Supabase middleware is no sign-in of the app's own.
5. **Lovable's git refuses worktrees (fixed in 0.6.6).** Its sandbox wraps git: "'git worktree' is not allowed. Only stage and commit your work (git add, commit, rm, mv, restore); the platform pushes your commits. Do not attempt to circumvent this." `git cat-file -e` is refused too; reading (`ls-tree`, `show`, `diff`, `archive`, `cat-file`) is allowed. Where a worktree is refused, a version's files are written out with `git archive` into the garden's own folder, and a warm copy switches by rewriting the files that differ. Nothing in the repository changes, and git is never reached another way.
6. **Helper scripts went to Lovable's own program (fixed in 0.6.8).** Lovable runs Vite inside `oj`, so `process.execPath` was `oj`, and `node -e …` helpers (the process keeper, a version's Vite) failed with "unexpected argument '-e'". They now run with the `node` on PATH there. And each Vibegarden update commit changes its own range, so Vibegarden is left out of both sides, at any range, before packages are compared.
7. **No bubble on Lovable's TanStack scaffold (fixed in 0.6.9).** Under Lovable's dev server, server-rendered pages arrived without the bubble's line (the same app gets it locally). 0.6.7 had Vite's own client load the bubble, which works under Vite but not in Lovable, whose server has its own client: see "Why some apps had no leaf" below.
8. **The shareable link 404s (said in builders.md, 0.6.3).** `id-preview--….lovable.app` serves a build, never the dev server. builders.md tells the agent to send people to the leaf or to `/vibegarden` in the editor's own preview.

Not Vibegarden's, met on the way:
- **Lovable's 24-hour package safeguard.** A project can refuse packages published less than a day ago. On a release day Lovable's agent asks for a Vibegarden-only exception (#4, #12, #13 asked; the others installed at once).
- **Stale previews after a push.** Pushing an outside app's history over a remix left the preview showing the remix's old app until the agent next ran.
- **Lovable's agent writes `AGENTS.md`** ("project guidance") alongside the setup, unasked.

## Results (0.6.8, 2026-12-19)

Screenshots: the Notion page "Vibegarden lovable tests", section "Rerun on 0.6.8".

| # | Opens from the editor | Pictures | Before and after |
|---|---|---|---|
| 1 | 🟢 link and leaf | 🟢 6 pages | 🟢 a prompt made today, the first commit, an Edit page request |
| 2 | 🟢 link | 🟢 1 page | 🟡 no visible change in its history; named "dev-server" |
| 3 | 🟢 | 🟢 1 page | 🟢 prompts back to April |
| 4 | 🟡 link 404s, leaf works | 🟢 31 pages | 🟢 a change from 4 days ago, each difference named |
| 5 | 🔴 404, no leaf (a PWA) | not seen in the editor; 28 pages for the agent | not seen |
| 6 | 🟢 | 🟢 13 pages | 🟢 back to January |
| 7 | 🔴 404 in the editor; 🟢 at `https://<project>.lovableproject.com/vibegarden` | 🟢 144 pages | 🟢 |
| 8 | 🟢 | 🟢 1 page | 🟢 February prompts, a logic change from the code |
| 9–13 | 🔴 the app's 404 ("Not Found" on #10) | not seen | not seen |

Journey: J1 🟢 (re-importing is the only way to update a skill in Lovable). J2 🟢 13 of 13 loaded the skill and asked first. J3 🟢 (a 24-hour package exception on release days). J4 🟡 6 of 13 from the editor, one more from the leaf. J5–J7 🟢 wherever the garden opens. J9 🟢 the whole Edit page loop on #1: a note on a picture, Copy request, pasted into Lovable, the change made, and shown before and after.

Inside Lovable, with nothing on a computer, the garden now pictures every visitor page and shows each prompt's page before and after. What looked like a garden that wouldn't open on about half the apps was Lovable's preview asleep, as the next section says. The prompts themselves are still Lovable's commit summaries, not the words typed.

## Why `/vibegarden` still showed a 404 (later on 2026-12-19, 0.6.8)

The 🔴 and 🟡 under "Opens from the editor" above were not about the apps. Lovable's editor has two preview frames:

| Frame | Host | What it serves | When |
|---|---|---|---|
| `static-preview-panel` | `id-preview--<project>.lovable.app` | a saved build (`/assets/index-….js`): no garden, no leaf | on opening a project whose sandbox sleeps |
| `live-preview-panel` | `<project>.lovableproject.com` | the dev server (`/@oj/client.js`, `/vibegarden/bubble.js`) | after the refresh button beside the address, 10 to 20 s later |

#1, which had passed that morning, gave its own 404 in the afternoon, in the static frame. One click on refresh brought the live frame and the garden, with no change to Vibegarden or the app.

| Tried on 0.6.8 | Result |
|---|---|
| `?preview-path=/vibegarden`, asleep (#1, #5, #7, #9–13) | the app's not-found page on all 8 |
| The same, then refresh | 🟢 the garden on all 8, #5 (the PWA) among them |
| Page picker to `/vibegarden`, asleep (#8) | the app's 404, still the static frame after 20 s; 🟢 after refresh |
| Page picker from `/` to `/vibegarden`, live (#5, #12) | 🟢 (#12 had no bubble then, so something other than its reload opened the garden there) |
| The leaf on `/`, live | 🟢 drawn on #5; 🔴 missing on #10 and #12 (next section) |
| `https://<project>.lovableproject.com/vibegarden` in its own tab, asleep (#6) | "Lovable proxy error" |

The garden drawn over the app in the same page, proposed before, was not built: it would be the bubble's, and the page with the 404 is a build, which never has the bubble. builders.md now tells the agent to pass on the refresh. Not tried: how long a sandbox stays awake, and which frame a user sees right after the agent's first setup.

## Why some apps had no leaf (0.6.9)

#10 and #12 had no leaf in the live frame either. Both are TanStack Start apps. Lovable runs its projects on its own Vite-compatible server, [oj](https://github.com/lovablelabs/oj) (0.5.20 in #10's sandbox), and for a Start app oj:

- writes the page's HTML itself, so neither `transformIndexHtml` nor the line our middleware adds reaches it;
- serves its own client (`/@oj/client.js`, `/@oj-start/client-entry.js`) in place of Vite's, so the loader 0.6.7 put in Vite's client never runs;
- runs a plugin's `transform` on the app's own modules.

Since 0.6.9 the plugin adds the same loader to the module that calls `createRootRoute`, which is on every page of a TanStack app. The app's file isn't changed, and the loader does nothing on the server. Checked on this Mac on #13's repository with the other two ways switched off, as in Lovable: the leaf is drawn once, with no hydration error.

Then inside Lovable, with 0.6.9 from npm, on all five TanStack apps:

- #12: 🟢 the leaf is in the editor's live frame, its panel says "16 pages", and **Open the garden** opens it there.
- #11: 🔴 still no leaf. Its one page is static HTML that a server route answers, which never loads the app's script. `/vibegarden` in the preview's address opens its garden. Now in [known issues](../known-issues.md).

- #2, #10 and #13 (updated later the same day with "Update Vibegarden to 0.6.9" in Lovable's chat): 🟢 after one refresh the leaf showed on all three, and **Open the garden** opened it in the editor. #2 shows 1 page, #10 21 pages, #13 2 pages with its admin area locked and its first commit under Changes. #10's agent asked again for a same-day exception to the 24-hour package rule; #2 and #13 reused theirs.
- Pictures and before and after on the same three, later that evening: 🟢 pictures on all three (Home on #2 and #13, 18 of #10's 21 pages, each shown on hover with when it last changed). 🔴 before and after on all three, for three different reasons. Lovable's agent read the garden's state from inside the sandbox (read-only commands; 6 chat messages, plus 1 for the test change on #2):
  - #2: a test change made in Lovable's chat ("CFO Command Center" to "CFO Cockpit", a button turned green, in `src/data/finance-data.ts` and `src/routes/index.tsx`) was read from git within seconds and compared, but judged `same`, so it was left out of Changes and Home's timeline. Both captures were the same file, and it held the old heading. The warm copy's files were already the new commit, and minutes later it served the new code. The same repository on this Mac, through `scripts/bench-compare.mjs`, compares correctly: before "CFO Command", after "CFO Cockpit". Vibegarden swaps a warm copy's files and waits at most 3 seconds for Vite to serve them (`switchTo` in `src/change-copy.mjs`), then takes the picture whether it has or not. In Lovable's sandbox, where the copy also shares the machine with oj, that wasn't enough.
  - #10: no change listed and every page's timeline empty. The garden had the history (`/vibegarden/changes` and Home's own history both answer), but every Visitor page compared as `unsure` or `none`, which the viewer leaves out. Its Supabase keys are placeholders (see above), so every data request fails and every page counts as partial. A real project's keys would load. Member's side had two `ready` pages.
  - #13: the MVP commit is listed with the locked Admin page alone. It changed Home by 175 lines, but Home was never compared for the Visitor, and one capture says "This version showed a blank page". Same placeholder keys as #10.
