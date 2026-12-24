# One command, seven verbs

Status: built 9 December 2026, released in 0.3.0.

Since then (12 December 2026): `test`, `before` and `after` were set aside with their flags ([the stash](../../stash/README.md)). The command is a bare `vibegarden` with `signin`, `init` and `traffic`; a bare run still hands over to the live garden, which now takes the pictures a test run used to.

Since then (24 December 2026): the first bare run a person makes in an app runs `init` too ([init on first use](2026-12-24-init-on-first-use-design.md)).

## Why

Trying Vibegarden from the README on a test app took two commands for one look (`npx vibegarden`, then `npx vibegarden dev` in another terminal), a `--url` the CLI could have found itself, a role config written by hand after `auth --out`, and five flags to record one change (`change begin … --role --test --name --url`). The live garden already grows the same tree as a source-only run (garden.mjs), so the two were never two steps. Nobody uses the CLI yet, so the old forms go without aliases.

## The commands

```
vibegarden [folder]        Draw the tree. At a terminal, stays live at /vibegarden while your dev server runs
vibegarden test [folder]   Open the app in a browser and run the tests
vibegarden signin [who]    Sign in once; later runs walk that journey too
vibegarden before <test>   Record one test before a change
vibegarden after           Record it again after the change, and write the file to compare
vibegarden init [folder]   Put /vibegarden in the app's own dev server
vibegarden traffic <file>  Show measured traffic on the garden
```

Removed: `dev`, `changes`, `pages`, `auth`, `change begin|finish`, the `flow-tree` and `flow-tree-auth` bins, `--scenarios`, and `--url` on the bare command. Data compatibility (a `.flow-tree/` suite folder, history carried from `~/.flow-tree`) stays: that is files, not commands.

## Decisions

- **The bare command goes live by itself.** It writes the tree as before. Then, when it runs at a terminal (stdout a TTY, not CI, not `--json`) and the app's dev server answers (on the port its Vite config or dev script names, only there; else, in a folder with a `package.json`, a usual one), it keeps running as the live garden (the old `dev` proxy) and opens `/vibegarden` instead of `index.html`. With no dev server it exits and says how to see it live. `--live` keeps it running regardless (an agent starting it in the background; the garden says when the app is down), `--port` picks the garden's port. A busy port that already serves a garden is opened, not fought over.
- **`test` finds the app.** The browser run takes the same address the live garden finds; `--url` names another. No app answering is an error, never a quiet source-only run, so `--strict` can't pass by accident.
- **`--json`** on `vibegarden` and `test` prints the run as JSON on stdout (paths, counts, broken tests, the run and its changes, the pages file) instead of the summary. It replaces `changes --json`; the plain summary already lists what changed.
- **Every browser run writes the pages file** (`<out>/pages/pages-<rev>.vibegarden.json`, what `pages` wrote) for a builder's preview. Its path is in `--json` and on a `Pages:` summary line.
- **`signin [who]`** (default `member`) opens the found address, waits for a session as `auth` did, and saves it to `~/.vibegarden/.sessions/<repo>/<who>.json` with private permissions: outside the output folder, as the README requires. `vibegarden`, `test`, `before` and `after` add every saved sign-in as a journey. `--config` still adds roles, laid over a saved sign-in of the same name (keeping its session unless it names another file); contexts (owner, collaborator) still need it for `startPaths` and `verifyText`.
- **Before and after is the agent's job.** The skill records every visible feature change it makes, without being asked: `before` on the test that walks the feature (written first if none fits), the edit, then `after` once, uncommitted. The user reads both results in the agent's report and opens the file in the garden. The commands stay for people who edit by hand.
- **`before <test>`** takes the journey from the test and the name from its title (`--name` overrides). **`after`** finishes the one change still open; `--id` picks one when several are. A finished change asked again prints its saved result, as `finish` did.
- **Setup is one command; the rest is prompting.** `vibegarden init` also leaves a marked note in the app's `AGENTS.md` (and has `CLAUDE.md` import it): before an edit a person will see, run `before <test id>` (writing the test first when none walks it; a test of something new reads Broken before), then `after`, and end the reply with the Before and After lines and the `See it:` address. The note lives in the app, so it works in any agent and any later session without the skill; `init` replaces it in place on a later run and leaves the user's own text alone. Not written with `--preview`: a builder's agent can't run commands.
- **A change has an address.** Live hosts serve `/vibegarden/change/<id>`, the garden opened on that change's test with Side by side showing, and `/vibegarden/changes/<id>.vibegarden.json`, its one file. `after` ends with `See it: <origin>/vibegarden/change/<id>`, naming the app's own dev server when it serves a garden, else the live garden on :5199, else saying to run `vibegarden` first. The id is the change's own (`<name>-<4 hex>`), not a commit hash: an agent's edit is usually uncommitted when it is recorded.
- **`after --again`** records the after side once more, for the change begun last or `--id`. Without it a Broken after side was a dead end for an agent that then fixed the app without committing; the old answer (`before --at HEAD` on a copy) was too much to ask of every change.
- **`--reset` implies `--allow-writes`.** A reset command is the user saying tests may save data. `--allow-writes` stays for apps with no reset command.
