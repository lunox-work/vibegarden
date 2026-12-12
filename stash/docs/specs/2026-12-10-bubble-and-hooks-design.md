# Set up once: a bubble on the app, and hooks that hold the agent to recording

Status: built 2026-12-10, released in 0.4.0. Checked with three real Claude Code sessions on a copy of a test app; what they showed is in `docs/known-issues.md` under Bubble and hooks.

Since then: set aside on 2026-12-12 ([the stash](../../README.md)). The bubble stays on the app's pages as a button that opens the garden, with the page count; its announcements, its Changes and Broken lists, and the hooks are here.

Since then: [hassle-free setup](2026-12-10-hassle-free-setup-design.md) changed the hooks. `init` writes four, the fourth approving the exact recording commands. Every edit within 1.5 s of the first refusal is refused with it, and the command the agent is sent to carries `--name`. The end-of-turn reminder answers with `additionalContext`, and names `--start` only for an app that isn't Vite or Next. `isSource` is in `src/source-files.mjs`, the hooks' texts are in `src/hooks.mjs`, and the words are in the AGENTS.md table. The bubble also greets a first visit, shows a line while a side records, and offers a prompt to try.

## Why

Since 0.3.0, `vibegarden init` is the whole setup: the garden is at `/vibegarden` on the app's dev server, and a note in `AGENTS.md` asks the coding agent to record every visible change before and after and to end its reply with a `See it:` address. Trying that from the published package on a test app left three gaps:

- Nothing on the app's own pages says the garden exists. A person has to know the address.
- Recording depends on the agent choosing to follow the note. It can forget, and once it has edited, the before side is gone.
- A recorded change is reachable only by its direct address. When the agent's reply leaves the address out, the change is lost to the person.

## What a person does

`npx vibegarden init`, once. From then on:

- every page of the app in dev carries a small round button, bottom right, that opens a panel with recent changes, broken tests and a way into the garden;
- they prompt their coding agent as usual, and when a change is recorded the button announces it and links to its before and after.

## Decisions

- **Setup stays `vibegarden init`. No new command.** It also writes Claude Code hooks, and the Vite plugin it adds also puts the bubble on the app's pages. With `--preview` the hooks are not written (a builder's agent can't run commands); the bubble still shows.
- **Hooks make the note binding, for Claude Code.** `init` merges three command hooks into `.claude/settings.json` at the repository root: `UserPromptSubmit`, `PreToolUse` on the file-editing tools, and `Stop`. They run a script that ships in the package (`bin/hook.mjs`), so there is nothing new for people to learn. Other agents stay on the `AGENTS.md` note. The hooks are identified by their command, replaced in place on a later `init`, and the person's own hooks are never touched. A settings file that isn't plain JSON is left alone and `init` says so.
- **Three checks in a turn, each at most once.**
  1. *The first edit.* The first time in a turn the agent edits one of the app's source files while no change is open, that edit is refused once, with the command to run first (`npx vibegarden before <test id>`). A second attempt goes through, which is how the agent says "nothing a person sees changes here". Edits to the suite (`.vibegarden/`) are never refused, so a missing test can be written first.
  2. *The end of the turn, with a change open and the app's files changed since its before side.* The agent is sent back once to run `npx vibegarden after` (or `after --again` when files changed after the after side was recorded). A change that is open with nothing edited yet, because the agent stopped to ask a question, is left alone.
  3. *The end of the turn, with source files changed and nothing recorded.* The agent pushed past the first check or edited through the shell. It is sent back once with the command that records the before side from a copy of the last commit (`before <test id> --at HEAD --start "<dev command with {port}>"`), then `after`.
  The agent is never trapped: every check gives way the second time.
- **The fallback's limits are said, not hidden.** A copy of the last commit records signed-out tests only, needs git, and puts any earlier uncommitted work on the wrong side of the comparison. Where it can't work, the agent is told to say in its reply that the change wasn't recorded and why.
- **"Source file" means what the scan reads as app code**: the same extensions and exclusions as `isSource` in `src/scan.mjs`, inside the app's folder. This includes server code in the same folder; one extra nudge per turn there is accepted for now.
- **The bubble is one script the Vite plugin injects** into the app's HTML (`transformIndexHtml`, `apply: "serve"`, so a build never has it). It is served by the host at `/vibegarden/bubble.js`, draws inside a shadow root so the app's styles and its own can't touch each other, and has no dependencies and no build step, like the viewer. `vibegarden({ bubble: false })` leaves it out.
- **The bubble hides from automation.** It draws nothing when `navigator.webdriver` is true or `window.Cypress` is set, so it never appears in Vibegarden's screenshots, clips and comparisons, or in the app's own browser tests.
- **A panel, not just a link.** Click opens a small panel on the page: **Changes** (recent recorded changes, each with its Before and After results, linking to `/vibegarden/change/<id>`), **Broken** (broken tests, each linking to its replay), the counts line, **Open the garden**, and **Hide**, which puts the bubble away for that browser tab. When a change finishes that this browser hasn't shown yet, the button is marked and a short line links to it; changes that already existed on first load are not announced.
- **The bubble asks; it doesn't hold a stream.** It reads `/vibegarden/status.json` every few seconds while its tab is visible, and at once when the panel opens. A server-sent event stream per app tab would take one of the browser's six connections to the app's origin for every open tab and could starve the app's own requests.
- **The garden lists changes and can open a test by address.** The footer gets **Changes**, the same list as the panel's, since today a change has an address but nothing links to it. `/vibegarden/#open=<node id>` opens that node's replay, so the panel's Broken rows have somewhere to go; it works in a saved report as well.
- **One status file for both.** `/vibegarden/status.json`: the counts as the footer has them, the broken tests, and up to 20 recorded changes, newest first, read from `<out>/pairs/*/pair.json`. It carries only what the garden page already shows.

## Words people see

To be added to the table in `AGENTS.md` before the strings are written.

| Where | Words |
|---|---|
| The bubble's button | label and tooltip "Vibegarden"; marked: "Vibegarden: a change was recorded" |
| Announcement beside the button | "Change recorded: Pricing annual savings" · **Watch before and after** |
| Panel | heading "Vibegarden"; sections **Changes** and **Broken**; **Open the garden**; **Hide** (tooltip "Hide in this tab") |
| A change's row | its name; under it "Before: Works · After: Broken", "Before: Works · waiting for its after side", or "Before: incomplete" |
| Empty | "No changes recorded yet. Ask your coding agent for a change." · "Nothing is broken." |
| Counts line | as the footer: "38 work · 2 broken · 12 pending" |
| Garden footer | **Changes**, opening the same rows |
| `init` | "Added Claude Code hooks to .claude/settings.json: they hold your agent to recording every change", "Updated the Claude Code hooks in .claude/settings.json", "Couldn't change .claude/settings.json safely: it isn't plain JSON. Left it alone." |

What the hooks say is read by the agent, not by people; the texts are in the build plan.

## Not in this round

- The bubble on Next.js (it needs `init` to edit the root layout) and on frameworks that don't serve an `index.html` through Vite.
- The bubble on the `:5199` live garden, which is only used before `init`.
- Hooks for agents other than Claude Code.
- The garden recording changes by itself with no agent involved.

## Costs accepted

- Every visible change takes longer: the agent picks or writes a test and records twice.
- The hooks are in the repository, so they apply to everyone who uses Claude Code in a clone of it. A clone where vibegarden isn't installed yet shows a hook error that blocks nothing until the install.
- A turn that only refactors source files is nudged twice (first edit, end of turn) before it is let go.
