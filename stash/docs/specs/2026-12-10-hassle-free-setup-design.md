# Hassle-free setup: design

Status: built 2026-12-10, released in 0.4.0. Checked with two real Claude Code sessions on a copy of a test app, run without allowing `npx vibegarden`: the fourth hook let `before --at HEAD` and `after` run with no prompt while every other command was still refused; the bubble showed both recording lines with a four-word name; the end-of-turn reminder sent as `additionalContext` continued the turn with no hook error, so decision 5 holds. `before` and `after` with no dev server running started the app, took about 5.5 s each and left nothing listening. The first-ever browser install at `init` was not timed: the checking machine already had Playwright and Chromium. Deviations from the plan: an app that names no port waits on Vite's 5173 or Next's 3000 (nothing answered there, or the run would have used that app); `init` without a terminal to open from prints "Your app is at <address>: …"; on a phone the bubble's link sits under the line.

Since then: set aside on 2026-12-12 ([the stash](../../README.md)). What stayed in `src/init.mjs`: installing or updating the package before any edit, and getting the browser ready.

Follows [bubble and hooks](2026-12-10-bubble-and-hooks-design.md). That round made setup one command. This round removes what still interrupts a person after it.

## Who this is for

Someone who builds with a coding agent and reads little. They run one command, then only prompt. Anything that asks them a question, makes them wait without saying why, or fails with a task for them to do is a place they stop.

## What interrupts them today

Each was seen in the check on 2026-12-10 or read in the code.

| # | What happens | Where |
|---|---|---|
| 1 | The browser (Playwright, and Chromium when there is no Chrome) installs during the agent's first recording: about a minute, in the middle of a change | `src/optional.mjs`, `src/browser.mjs` |
| 2 | Claude Code asks permission for every `npx vibegarden before` and `after` | `init` writes hooks but no permission |
| 3 | `init` ends with two lines of text. Nothing opens, nothing shows that it worked | `src/init.mjs`, its last lines |
| 4 | `before` and `after` stop with "Your app isn't running" | `changeMain` in `src/change.mjs` |
| 5 | Claude Code shows "stop hook problem" when the end-of-turn hook does its job | `runHook("stop")` answers `decision: "block"` |
| 6 | The agent names a change with the whole prompt, and the bubble cuts it to "Show a …" | `AGENT_NOTE`, `.say span` in `bubble.js` |
| 7 | While the agent records, the person sees nothing | the bubble only announces finished changes |
| 8 | The README opens with two different starting commands and 390 lines | `README.md` |

## What good setups do

- **One command does everything, slow installs included.** `npm init playwright` installs browsers during setup.
- **Setup ends with something to look at.** A browser tab opens on a tour or an example page.
- **No "is it running?" step.** The tool wraps the dev command.
- **A prompt to paste into the agent.** Trigger.dev, Cap and Cloudinary lead with one.

## Decisions

### 1. The browser is ready when `init` ends

After its edits, outside `--preview`, `init` gets the recording browser ready: it loads Playwright (installing it into `~/.vibegarden/.runtime` when missing) and launches the browser once (installing Chromium when there is neither Playwright's Chromium nor Chrome). The existing "Installing … (once)…" lines are the progress. It runs last, so stopping it leaves a complete setup. A failure never fails `init`: it says so and the first recording tries again.

### 2. Claude Code records without asking, for the recording commands only

A blanket permission rule (`Bash(npx vibegarden *)`) is **not** used. `--reset`, `--start` and `--install` take shell commands, so that rule would let an agent run any command without a prompt. Permission rules that try to exclude arguments can be dodged with quoting.

Instead a fourth hook approves a Bash call only when the whole command is one of these exact shapes, and stays silent for everything else:

```
npx vibegarden before <test id> [--name "<text>"] [--at <commit>]
npx vibegarden after [--again] [--id <change id>]
```

each optionally followed by ` 2>&1`. Nothing else may be in the command: no other flag, no `;`, `&&`, `|`, no `$`, backtick or backslash inside the name. A command that doesn't match gets Claude Code's normal prompt. The person's own deny rules still win.

So that the end-of-turn fallback fits this shape, `--at` no longer needs `--start` in a Vite or Next app: Vibegarden uses the command it already knows (`startCommand`). `--start` still overrides it, and is still required elsewhere.

**What this trusts.** An approved `before` or `after` runs the app's tests in a browser, and (decision 4) may start the app with its own `dev` script. That is the app's own code, which the agent can already edit and the dev server already runs. It never runs a command from the command line. The README says this where it describes the hooks.

### 3. `init` ends by showing it worked

At a terminal, when the dev server answers, `init` opens the app in the browser (the same rule as `shouldOpen`; `--no-open` keeps it closed). The first time the bubble runs in a browser it greets once: "Vibegarden is set up. Ask your coding agent for a change and it shows up here." The panel's empty Changes has **Copy a prompt to try**, which copies a first prompt. When the dev server isn't running, `init` says to start it and where the bubble will be. Vite only, like the bubble.

### 4. Recording starts the app when it isn't running

When no dev server answers and no `--url` is given, `before` and `after` start the app with its `dev` script (through the app's package manager), wait up to 60 s for the port its setup names, record, and stop it again. A temporary start: nothing is left running, so a later `npm run dev` never meets a busy port. The See it line then says to start the dev server and gives the address on it. With no `dev` script, or no port named in the setup, today's error stays.

Not chosen: leaving the app running. A server the person didn't start is a surprise when their own `npm run dev` finds the port busy.

### 5. The end-of-turn hook stops looking like a failure

The Stop hook answers with `hookSpecificOutput.additionalContext` ("non-error feedback for Claude; the conversation continues") instead of `decision: "block"`, **if** a real session shows the turn still continues and the "stop hook problem" notice is gone. If not, `block` stays and the known issue stays open. The first-edit refusal keeps its form: Claude Code frames any refusal as "hook error", only the agent reads it, and agents read it correctly.

### 6. Short change names

The note, the skill and the hook texts ask for `--name` in three to five words. The bubble's announcement wraps to two lines before cutting.

### 7. The bubble shows a recording in progress

While `before` or `after` records, the bubble's ring pulses and it says "Recording before the change: Most popular badge" (or "after"). `recordSide` writes a small marker in the output folder and removes it; `status.json` carries it while it is fresh. The bubble polls every 2 s, so short recordings can still be missed, which is fine. No pulse under reduced motion.

### 8. The README opens with one command

`npx vibegarden init`, three lines on what happens next, a short clip (the bubble announcing a change, then Side by side), and a prompt to paste into an agent. `npx vibegarden` alone moves under "Just look first".

## Words people see

Add these to the table in `AGENTS.md` before writing them in code.

| Where | Words |
|---|---|
| `init`, hooks line | "Added Claude Code hooks to .claude/settings.json: they hold your agent to recording every change, and let it record without asking you each time" |
| `init`, browser | "Couldn't get the browser ready: <reason> The first recording will try again." |
| `init`, last lines (Vite) | "Opened your app: the Vibegarden bubble is in its bottom right corner." or "Start your dev server: the Vibegarden bubble is in the bottom right corner of your app." Then the existing "Then ask your coding agent for a change: …" |
| bubble, first time | "Vibegarden is set up. Ask your coding agent for a change and it shows up here." with "Dismiss" |
| bubble panel, empty Changes | **Copy a prompt to try**; after a click "Copied"; the prompt: "Make one small change a visitor can see on the home page, your pick, and show it to me before and after." |
| bubble, recording | "Recording before the change: <name>" / "Recording after the change: <name>"; button label "Vibegarden: recording a change" |
| CLI, app not running | progress "Your app isn't running, so starting it with npm run dev…" and "Stopped it again."; errors "npm run dev didn't answer at :5210 within 60 s. Its last lines: …", "npm run dev stopped before it answered (exit 1). Its last lines: …" |
| CLI, See it after a temporary start | "See it: start your dev server, then open http://localhost:5210/vibegarden/change/<id>" |
| CLI, `--at` elsewhere | "--at needs --start here: the command that runs the app, with {port} where the port goes." |

## Later: sign in from the bubble

Most apps built this way sit behind a login, and `vibegarden signin` is a terminal command. A button in the bubble is the obvious next step. It is not in this round because it needs decisions first:

- **Don't copy the person's own session.** Their browser and the recording browser would share one refresh token. Providers that rotate refresh tokens (Supabase does) can then sign the person out of their own app.
- **Open the existing sign-in window instead.** The button would ask the dev server to run what `vibegarden signin` runs. That is a `POST` that starts a browser, so it needs the same-origin and token checks agent actions have (`src/host/agent-http.mjs`), and never in preview mode.
- **Sign-in detection fits few apps.** `signin` waits for `/api/auth/get-session` to answer with a user. An app on Supabase auth has no such address. That needs fixing before a button makes it easier to reach.

## Not in this round

- The bubble on Next.js (still Vite only).
- Hooks for agents other than Claude Code.
- The CLI and the hosts naming the output folder differently in a monorepo (`docs/known-issues.md`).
