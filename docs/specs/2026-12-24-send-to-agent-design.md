# Send to your agent

Status: built 24 December 2026, released in 0.6.13, in beta.

What a person types in the garden goes to the coding agent they are already using: the box at the foot of **Changes**, and the edits pinned with **Edit page**, through one Send.

## Can it be done?

For Claude Code, yes, into the session that is open, with its conversation. The terminal, the desktop app and the IDE extensions run the same engine and read the same hooks from the repository's `.claude/settings.json`. A command hook with `asyncRewake` runs beside the session and, when it exits with 2, starts a turn with what it wrote ([hooks reference](https://code.claude.com/docs/en/hooks#run-hooks-in-the-background)). So one hook waits, quietly, for a prompt from the garden.

Tried on 24 December 2026 with Claude Code 2.1.357, before anything was built:

| Case | What happened |
| --- | --- |
| A terminal session, idle after a turn | woke in under a second |
| A terminal session nobody has typed in | the same |
| The streaming mode the desktop app drives | the same |
| A prompt sent while a turn runs | read between two steps of that turn |
| A tool that needs permission | the session asks the person, as always |
| `claude -p` | **never exits while a hook waits**: see "Attended" |

No other agent can be woken from outside. Codex and Cursor take a link that opens them with the prompt filled in, for the person to press Enter. Claude Code has one too, for when no session is open. Everything else takes a paste.

| Where the person works | What Send does |
| --- | --- |
| Claude Code, a session open in this folder | the prompt goes into it |
| Claude Code, none open | a new terminal session opens with it filled in |
| Codex, Cursor | a new chat opens with it filled in |
| Lovable, Bolt, Replit, a saved garden, anything else | it is copied |

## What the person sees

- **The box** says **Beta**. Beside Send is where it goes: the open session ("Claude Code · terminal"), and under it the other ways. The choice is kept; with none made, it is the session used last.
- **An edit** pinned on a page is in the box as soon as it has words, above what is typed, as an attachment is in a chat. A click opens it on its page; × takes it out. Send sends both together.
- **Over the page**, at its foot, a pill: "Click a part of the page to edit it", then "2 edits" and **Send**. It floats, so the page never moves. It is the same Send, and the only one where the column is closed or on a phone.
- **What was sent** stands over the box until it is done: "Waiting", "Working on it", "Done". One the session closed on says so, with **Send again**. The pill says the same over the page.
- The prompt is then in **Changes** as any typed to Claude Code, with the person's own words.

**Copy request**, **Clear notes** and the strip that held them are gone. **Ask an agent** (`VIBEGARDEN_AGENTS=1`) stays for a page, and is one of the ways in the box, for Lovable and Replit projects reached through their own servers.

## How it works

`<out>/inbox/`, readable by the person alone (`src/inbox.mjs`):

- `sessions/<session>.json`: a session that can be sent to, written by its waiting hook.
- `prompts/<id>.json`: a prompt on its way. `taken/<id>.json`: the same once a session has it. Moving the file is what takes it, so it is taken once.

`vibegarden hook listen` runs on `SessionStart` and `Stop`. A newer one replaces the older of its session. It ends when its Claude Code does. A prompt is **done** when its session waits again after taking it.

The dev server's side is `src/host/send.mjs`. It takes a request only on this machine, from the garden's own origin, with the page's token. Never in a builder's preview.

**Attended.** `claude -p` waits for its hooks, so one that waits would hang a script or CI. The hook waits only where Claude Code says a person is there (`CLAUDE_CODE_SESSION_ATTENDED=1`; a `claude -p` started inside a session has 0). That variable is not in the reference. Where it is missing the hook doesn't wait, and Send opens a new session instead.

## What the agent is told

That the person typed this in Vibegarden and pressed Send, and that it approves nothing. Their words are between `<vibegarden-prompt>` tags, by which Changes finds them again; where each edit is in the code follows. The session's permissions are untouched. Claude Code itself marks what a hook says as not typed by the user, and nothing here argues with that.

The hook of [23 December](2026-12-23-change-hook-design.md) says nothing to the agent. This one does, and only this: what a person sent, when they sent it.

## Limits

- Anything that runs on the dev server's own origin could read the page's token, the app's own scripts included. That code already runs on the person's machine by their choice. `vibegarden init --no-hook`, or `VIBEGARDEN_HOOK=0`, turns sending into a session off.
- A session in another worktree isn't offered: its files aren't the ones this garden shows.
- A session that was open before `init` ran may have to be opened again: one in the desktop app didn't take up a hook added while it was open.
- Not tried: a prompt sent into the desktop app itself (its engine, its streaming mode and its attended flag were), the VS Code extension, Windows, and the links that open Codex and Cursor.
