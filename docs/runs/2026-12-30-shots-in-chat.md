# Before and after in the agent's chat, in real sessions

30 December 2026. [Spec](../specs/2026-12-30-shots-in-chat-design.md). Does a coding agent run `vibegarden shots` when it has changed a page, and what does the person get?

## How

A made-up Vite and React app of four pages, set up with `vibegarden init` from this checkout, its dev server running. Fifteen prompts, each a new headless Claude Code session (`claude -p`; 12 on Sonnet, 3 on Opus), thirteen of them on work earlier ones had left uncommitted. Edits were accepted, and of commands only what Claude Code lets through by itself and the rule `init` writes. The machine was busy with other work (load 20 to 47 on ten cores), so the times are a bad day's.

Claude Code ignores the rules in an app's settings until the person has trusted the folder, once, as they first open it. These folders weren't, so from the second session on the same rule was given on the command line.

## What came of it

| | Sessions |
|---|---|
| Changed the app, and the agent ran the command | 14 of 14 |
| Asked a question only, and it didn't | 1 of 1 |

What the first ten that ran it, or tried to, were told, and what was done about it:

| Told | Sessions | Since |
|---|---|---|
| The before and after | 2 | |
| "It started from code no commit holds", on top of another session's uncommitted work | 4 | mended |
| "Claude Code kept no copy of this file from before the turn" | 1 | mended |
| "No garden is running", while one was, on a machine at load 45 | 1 | the kept address is asked first, and once more |
| Not ready in 20 seconds, two apps being compared at once | 1 | as meant |
| The command wasn't allowed: the folder wasn't trusted | 1 | as Claude Code means it |

Then four more on the mended code, on seven sessions' uncommitted work and each other's: a line on one page, a dark header, a new page and a removed one. All four had their pictures, and the agent ended its reply with a link to each. The one pair looked at closely had the other sessions' work on both sides, and only the asked line differed. The command took 14, 17, 25 and 36 seconds.

The first wording, "Don’t open them yourself", came back to the person as "I didn't open them", over bare paths. It now asks for links and says there is no need to open them.

## Not tried

- A session in VS Code or the desktop app that sends the files by itself. That VS Code shows a sent picture as a row was seen by hand before this was built.
- Any agent but Claude Code.
- An app that takes longer to start than this one, and an app with a sign-in.
