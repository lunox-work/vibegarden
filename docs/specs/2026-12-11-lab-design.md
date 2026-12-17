# The lab: a real app-builder app inside this checkout

Status: built 2026-12-11: `npm run lab` with reset, time travel, the linked newcomer path and the history index; `npm run try` runs on a temporary clone of the lab's mirror. Not yet done: one real agent session in the lab, and retiring the old test app (on the owner's word).
Since then: the lab's garden has a Dev panel, on only with `VIBEGARDEN_DEVTOOLS=1` since 2026-12-12, which `npm run lab` always sets (2026-12-11, `src/viewer/dev.js`, `src/host/dev-tools.mjs`): start from zero, restart, retake pictures, rebuild the history index and reset the lab from the page, with each stage's timing (the log and inspector it had at first were dropped on 2026-12-12: timings only). Since 2026-12-17 it resets all, the tree or the history; the lab's own app and index are reset from the terminal. See [development](../development.md#the-lab).
Since then: on 2026-12-17 the Dev panel got a log again, of where the time goes (`src/work-log.mjs`): each page of a picture pass by its phases, and tabs for the before and after index and the behaviour examples.
Since then: on 2026-12-14 two real Claude Code sessions were recorded against the pin (each under `lab/sessions/<name>/`; one of nine prompts: a question, an edit to a page, a short follow-up, an edit to a shared header, a backend function, commits one and two at a time, a question that edits nothing, an edit left uncommitted; each: its transcript, checkpoints, the commits it made as a bundle and what it left uncommitted), and `npm run lab -- changes` rebuilds each with the pin's history from nothing and checks the changes against `lab/changes/<pin>.expected.json` ([changes](2026-12-14-changes-design.md)). A recording is kept under `lab/`, so `--repo` removes it with the rest.
Since then: on 2026-12-12 the lab moved to another public Lovable export, chosen for tests of its own. The stand-in answers read-only functions too (`seed/rpc/<name>.json`). Phase 0 and the history numbers below are from the first app; it is kept, with its seed, under `lab/previous/`.
Since then: on 2026-12-18 the lab moved again, to a larger public Lovable export with staff roles and a guest portal, the old app and its recordings cleared. The stand-in answers an edge function read by GET from `seed/functions/<name>.json`; the install falls back when the export's npm lockfile lags its `package.json`; and what the app's own Vite plugins write into the clone as it starts is put back.
Since then: on 2026-12-13 the stand-in signs in a made-up user, so the garden's **Sign in** can be tried in the lab: any email with any password, or Continue with Google by the implicit flow as `member@lab.local`; `admin@lab.local` is an admin by its row in `seed/user_roles.json`. Its tokens are unsigned and nothing checks them. An edit to `backend.mjs` restarts it.

## Why

Working on Vibegarden against a real app meant a second repository and, to try anything unreleased, packing the checkout, serving it from a local registry and resetting that repository (`npm run try`). That is a minute per try, a git stash per reset, and nothing reloads. That app was also hand-written, with with a cookie sign-in, not what an app builder makes.

The lab puts one real app built in Lovable, with its full git history, under this checkout, and runs it with this checkout's Vibegarden:

- `npm run lab` starts it; an edit to Vibegarden shows in the open garden by itself.
- `reset` is a first run again in seconds.
- the app can be put at any commit of its history, or walked forward one commit at a time, while it runs.
- the history is a fixed input with a known answer for the history and behaviour-change features (the sidebar of prompts and the paths each one changed).

## What it is

```
scripts/lab.mjs          the entry point: start (default), reset, at, step, play, init, history
scripts/lab/serve.mjs    the app's own Vite, with this checkout's plugin added inline
scripts/lab/backend.mjs  the stand-in for the app's hosted backend
lab/                     ignored by git, rebuilt by npm run lab
  lab.json               the repository address, the pinned commit, the ports
  upstream.git           a bare mirror: the history, never edited
  lovable-app/           the working clone, reset and moved through history freely
```

**The app is fetched, never committed.** This repository carries no other project's code, names or credentials, and an app-builder export commits its backend keys (`.env`). The tracked scripts work on any Vite export of a builder; which repository and which commit is pinned are in the untracked `lab/lab.json`. The pin makes two machines identical. A `git bundle` of the mirror, kept outside the checkout, covers the repository changing or disappearing.

**Nothing is written into the app in the daily loop.** `serve.mjs` imports Vite from the app's own `node_modules` and calls `createServer({ root, plugins: [vibegarden()] })`, so the app's config, plugins and Vite version are its own, and only the plugin is this checkout's (by relative import). The working tree stays clean, so any commit can be checked out under the running server. It must change into the app's folder first: Tailwind finds its config from the working folder.

**No request reaches the app's hosted backend.** Vite gives process env priority over `.env`, so `serve.mjs` sets `VITE_SUPABASE_URL` and the key to the stand-in. The stand-in (`backend.mjs`) answers what a signed-out page asks: table reads from seed files (`lab/seed/`: made-up rows with fixed ids and dates; `eq.`/`in.` filters and `limit` are honoured), a single-row read like PostgREST (406 with no row), read-only functions from `lab/seed/rpc/<name>.json` (rows, the arguments that filter them and the paging arguments), auth as signed out. Writes, other functions and storage are refused; realtime accepts joins and heartbeats and sends nothing. Each request is logged, so a check can prove what a page asked for. Pages still load fonts, map tiles and marker icons from their public hosts.

**Two speeds of reload.**
- *Viewer* (`src/viewer/*`, and the modules `render.mjs` inlines): with `VIBEGARDEN_DEV=1` (set by the lab, never in a builder's preview) the host puts a fingerprint of that code in every live page and every snapshot, and watches `src/viewer/`. A page drawn from older code keeps its place in the tab (journey, open page or section, replay, Details, camera) and reloads, then goes back there. `render.mjs` reads the viewer from disk on every request, so the reload shows the edit. `bubble.js` is read fresh in dev mode.
- *Engine* (everything else in `src/`): the lab restarts the app's process, since modules are imported once. The open garden's event stream reconnects by itself and, if the viewer's fingerprint moved too, reloads.

**Installs are cached by lockfile.** `npm ci --ignore-scripts --legacy-peer-deps`: builders install with bun, which doesn't enforce peer ranges, and the binaries the app needs (esbuild, swc) arrive as optional packages without install scripts. One install per hash of the lockfile and `package.json`, kept across resets and checkouts. A lockfile out of step with `package.json` (bun is the builder's own installer, so its npm lockfile lags) falls back to `npm install --no-save` with the same flags, which writes neither file (2026-12-18).

## Commands

| Command | Does |
|---|---|
| `npm run lab` | Fetch and install if needed, start the stand-in and the app, open the garden. Restarts the app on an engine edit; the viewer reloads itself |
| `npm run lab -- stop` | Stops a running lab from another terminal. A second `npm run lab` prints the running one's addresses instead |
| `npm run lab -- reset` | The clone back to the pin (`git reset --hard`, `git clean`), Vibegarden's output and saved sign-ins for it removed, installs kept. Prints what it discards; `--keep` stashes instead |
| `npm run lab -- at <commit \| n \| date>` | The clone at that commit, the app left running. `n` counts first-parent commits from the first |
| `npm run lab -- step [n]` | Forward n first-parent commits (back with a negative n) |
| `npm run lab -- play [--from] [--to] [--pace]` | Steps forward on a timer, printing each commit's date, who made it and its subject |
| `npm run lab -- init` | The newcomer path from this checkout, linked: reset, `vibegarden init --yes`, and the checks `npm run try` makes |
| `npm run lab -- history` | The history index for the pinned commit, checked against the expected file beside it |

`npm run try` stays for release day: packed, through the local registry, on a temporary clone from the mirror outside this folder, so packages can't resolve from this checkout's `node_modules`.

## What Phase 0 showed (2026-12-11)

On a public Lovable export: Vite 5, React Router, Supabase, 16 routes, no tests, 389 commits over five months (385 by Lovable), 284 on the first-parent line.

- Install: 402 packages in 15 s with the flags above; a plain `npm ci` stops on a React 19 peer range.
- Start to an answering garden: about 3 s cold; a restart, 0.7–0.8 s listening and 1.0–1.1 s to the first garden page.
- Checkouts under the running server: the garden went from 10 to 12 to 15 pages across four commits from three months, without a restart. A commit from before the last lockfile change rendered on the newer install.
- A saved viewer file reloaded an open replay in 239 ms and came back to the same page.
- The garden's own pictures from a clean output folder: 14 Visitor pages in about 20 s, all three sizes in about 31 s. Two clean passes gave 18 of 20 pictures byte for byte; the other two differ in bytes, not to the eye.
- The hosted backend received nothing. The stand-in received only reads (and refused realtime, which the client retried with one console error each time; the stand-in has accepted it since Phase 1).

What the app showed about Vibegarden, to fix outside the lab: a page answering 500 was pictured as captured and kept; three pages that send a signed-out visitor to sign in were pictured before the redirect; a Signed-in journey is guessed for this Supabase app, which known-issues says doesn't happen.

## What a Lovable repository carries

What the history features can read, from the pinned export. Only git and the files: the person's prompt is in neither.

- **Commits.** Lovable writes one commit per reply, its subject Lovable's own summary. Since about January each reply is a merge on `main` whose side branch holds a "Preceding changes" commit and the work, so the first-parent line is about one entry per reply. Subjects: about a third start "Fix", about a third are exactly "Changes" (no words to use: the label has to come from the pages touched), then "Add", "Refactor", "Update". "Code edited in Lovable Code Editor" is a hand edit; a body of "Edited UI in Lovable" is a visual edit; "Save plan in Lovable" saves a plan; the template commit starts "[skip lovable]". The owner's own commits on GitHub carry another author.
- **Plans.** `.lovable/plan.md`: the latest plan-mode plan (cause, numbered changes, a file table), overwritten per plan.
- **Backend.** `supabase/config.toml`, timestamped `supabase/migrations/*.sql`, edge functions under `supabase/functions/`, and the generated `src/integrations/supabase/types.ts`: a schema change shows there as well, cheaply.
- **Keys.** `.env` is committed with the project's URL and publishable key: why the app is fetched, never committed here.
- **Installs.** `bun.lockb`, later `bun.lock`, and `package-lock.json` side by side; Lovable installs with bun. The lockfile changed only in the first two weeks, so most of the history shares one install.
- **Template marks.** The comment above the catch-all route in `App.tsx`; `lovable-tagger`'s `componentTagger()` in the Vite config, in a `defineConfig(({ mode }) => ({ … }))` with a `.filter(Boolean)` plugin list.

## The history index

`npm run lab -- history` walks the pin's first-parent line in its own clone (`lab/history-tree`), with no install, and writes `lab/history/<pin>.json`. Each step: its commit, date, who made it, a kind (template, reply, hand edit, visual edit, plan, revert, outside the builder), the subject and body, a label (the subject, or "Changed /discover" when the subject says nothing), commits folded into it, files, the pages they belong to at that commit (the ownership rule of `src/last-change.mjs`), shared files, routes added and removed, backend parts touched and the pages behind them, and the route count.

`cases` names ready-made inputs by step number, computed so any pin gets its own: pages added, a one-page fix, a schema change with its pages, a shared-only change, hand and visual edits, reverts, a step its next step fixes (broken then fixed), a subject that says nothing, the biggest folds.

The output is compared byte for byte with `lab/history/<pin>.expected.json`, which the first run writes and `--accept` replaces. A difference prints a diffstat and the command to see it. It is the known answer for the sidebar of prompts and the paths each one changed: change the index only on purpose, and accept the new answer in the same change.

On the pinned export: 284 steps in about 53 s; 265 replies, 5 hand edits, 4 visual edits, 4 outside the builder, 3 reverts, 2 plans, the template; 100 derived labels; routes appear at 10 steps and are never removed.

## Decisions

- The app lives in an ignored folder with its address in an untracked file, not a submodule or a tracked address: this repository names no other project.
- A read-only stand-in, not the hosted project, ever. A local Supabase from the app's own migrations comes after Vibegarden can hold a Supabase sign-in; it would give signed-in pages and each commit's schema, at the cost of Docker and slower resets.
- The synthetic sample (`test/fixtures/sample-graph.mjs`) stays under the automated viewer tests: it holds states a real app can't give on demand (every result, a fold at 13 leaves, behaviours, a recorded clip). By-eye checks of a viewer change happen in both: in the lab for how it sits on a real app, on the sample preview (`npm run preview`) for those states.
- What only the old test app had (cookie sign-in with roles, planted bugs, the app's own tests) is not ported. Real one-page fixes in the history stand in for planted bugs.

## Open

- Signed-out only until Vibegarden can hold a Supabase session (on the first app, 5 of 16 pages opened for a visitor).
- The stand-in keeps only the `eq.` and `in.` filters and `limit`, and saves nothing; seeds are fixed rows with fixed ids and dates.
- Map tiles, marker icons and web fonts come from public hosts; stub them in the recording browser if pictures drift.
- The first commits of the history (the template, day-one fixes) are untried.
