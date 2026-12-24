# Working on Vibegarden

Start with the requested file or symbol. Use the relevant sections of [architecture](docs/architecture.md) to find modules, viewer parts, output formats or design decisions. Read the pipeline for changes that cross subsystems.

## Small edits

For a clear, local change, edit directly and review the diff. This includes wording, styling, documentation, and fixes whose behavior the request already specifies. In this repo these edits can proceed without brainstorming, design approval, a spec or planning files, regardless of tool-call count. Use brainstorming for changes that need a design and planning files for work with several dependent steps.

Check the changed behavior with the smallest useful check when needed, such as one test file or a preview of the affected view. A docs-only edit needs its diff and links checked. Let the commit hook and CI on a pull request run `npm run test:unit`, and CI on `main` run `npm test` and the app suite after each merge (the push hook runs `npm test` too, only for a push to `main`). A red `main` gets a pull request that fixes it. Avoid running those suites as a routine step on each edit or repeating a check just before the hook runs it. Run a suite directly when diagnosing a failure, when a change spans enough behavior to need it, or when asked. Fix failing checks and keep the Git hooks enabled.

## Changes that need wider checks

- For viewer changes that affect layout or interaction, check the [sample preview and lab](docs/development.md#tests) at 1440, 1000 and 390 px as relevant to the change. Follow the [viewer rules](docs/viewer-rules.md) when changing the tree, its marks, journeys or page states.
- Use the [app suite](docs/development.md#tests) after changes to the scan, pictures, sign-in, hosts, or what falls or stands in a pot. Review any change in which pages each journey opens, leaves pending, drops or puts on saplings. Change expectations only for intended changes and say which in the commit.
- After changes to the scan, graph or pictures, grow the lab's garden from zero and check its timings. Say in the commit whether a changed tree or picture is an improvement or a regression.
- Run `npm run try` before a release and after changing `init`, the bubble or the Vite plugin. See the [development commands](docs/development.md).
- For visible or accessible wording in the viewer, CLI summary or skill report, consult the relevant rows in [Words people see](docs/words.md). Update the reference when adding new terms.

## Layout

- `bin/`: thin entry points. Logic goes in `src/`.
- `stash/`: work set aside on 2026-12-12, not removed: tests as leaves, the test runner and its clips, the replay, run history, a change before and after, the Claude Code hooks of 0.5.0, with their tests, specs and words. Nothing there runs, nothing in `src/` imports it, and it is outside `npm test` and the package. [stash/README.md](stash/README.md) is its index and says how to bring a part back. Don't edit it to keep it in step with `src/`; do read it before building again something it already holds.
- `src/viewer/`: browser code with no build step. The script parts share one scope and are joined in the `PARTS` order in `src/render.mjs`. A new part goes into that list. Top-level `const`/`let` in a part is visible to later parts only. Function names are shared by every part: a second `function x` in a later part silently replaces the first.
- `skills/vibegarden/`: the agent skill. It carries copies of the root `LICENSE` and `NOTICE`; change all four together.
- `docs/specs/`: dated design records (`YYYY-MM-DD-<topic>-design.md`), each with a Status line. Write a spec before a sizeable feature, and update its status when it is built. When later work changes part of one, say so in a `Since then:` line under its Status. When a later spec supersedes one, move its lasting decisions to "Decisions" in `docs/architecture.md` and delete it.
- Use `out/` for scratch previews and release candidates. Keep the lab, its app's code and all material describing or copying the app under the ignored `lab/` folder, out of tracked files and commit messages.

## Rules

- **Never edit `LUNOX.md`.** A person maintains it by typing it by hand, and no coding agent writes to it. Don't change, reformat, rename, move or delete it, not to fix a typo or a broken link, and not to keep it in step with other docs or the code. Reading it is fine. If it looks wrong or out of date, say so to the person and leave the file alone.
- **Generated reports and media belong outside the scanned repository.** The app keeps its dev integration in version control, and its `.vibegarden/` folder, of which Vibegarden reads only `settings` and never writes. `vibegarden init` may edit the app's package, dev config, Next route, Next root layout and a pages folder's `_document` (the bubble's lines, or a `_document` of Next's own with them where there is none), write today's Claude Code hook in the repository's `.claude/settings.json` beside the person's own (never with `--preview`), and take out the note and hooks 0.5.0's `init` wrote for before and after, and nothing else. The first bare `vibegarden` a person runs at a terminal in an app runs `init` without asking, once, and lists the files it changed; `--no-init`, a script, a pipe, CI and an app builder's shell never do ([spec](docs/specs/2026-12-24-init-on-first-use-design.md)). The hooks refuse nothing. The one that tells of a turn says nothing to the agent and always exits 0 ([spec](docs/specs/2026-12-23-change-hook-design.md)); the one that waits says to it only what the person sent from the garden, when they sent it ([spec](docs/specs/2026-12-24-send-to-agent-design.md)).
- **Evidence stays honest.** Nothing is marked observed without a browser seeing it, and nothing inferred is drawn as observed. Gaps never disappear: a page the browser never opened, or was stopped at, stays drawn as pending and says why, in its journey. A page that is someone else's is in their journeys alone: an area named for an account (`/admin`), a page whose code lets in only some kinds of person, or one a signed-in user was sent away from while someone else opened it. A page nobody could open is a gap, never someone else's.
- **Words in code and data:** a *journey* is one role's walk. A role's kind is `account` (guest, member) or `context` (owner, collaborator: the same account in a different relation to a record). People see a journey as its *user* (who) and *state*; contexts belong to a user, Member by default. Don't use "test" for journeys. The viewer still calls an open page a `replay` and its mode `"replay"`: names kept from the stashed replay so it can come back.
- **Local only.** The browser Vibegarden opens only ever targets localhost, only looks (it never clicks), and sits behind the writes guard (`src/guard.mjs`).
- **The person signs in, never the garden.** Read the [sign-in rules](docs/sign-in-rules.md) before changing sign-in, session copying, frames or sketches.

## Docs

User-facing docs are the README and the skill. Keep them in step with the CLI's options and output. The README is also the npm page, where relative links resolve against this repository on GitHub. Development and release steps: [docs/development.md](docs/development.md). Open problems go in [docs/known-issues.md](docs/known-issues.md) and leave it once fixed; notes from real-app runs go in `docs/runs/`. [LUNOX.md](LUNOX.md) is the product page: the ideal user journey, what is built, what is missing and the technical limits. A person keeps it by hand (see Rules), so something for it, such as a first real run somewhere new or a feature measured slow or costly across a whole app, goes to the person and into `docs/runs/`.
