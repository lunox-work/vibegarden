# Change notes in long conversations

27 December 2026. [Spec](../specs/2026-12-26-change-notes-design.md). It follows the [run on real apps](2026-12-27-change-notes-on-real-apps.md), where each session had one request.

## What was tried

Does a coding agent still write its notes when it was told to a long time ago? Three of the open-source apps of that run, at the commit before a real change, with the block `init` writes. Claude Code was asked twelve things in one conversation, as a person would: nine that change what the app does or shows, and a question, a refactor and comments to add. Nothing was said of notes. Sonnet 5.6 and Haiku 5.5 had each app once: six conversations, 72 requests. What the agent read at each step grew from about 10,000 tokens to between 98,000 and 215,000.

## Whether a note is written

| Requests that changed something | 1 to 4 | 5 to 8 | 9 to 12 | Refactors and comments that changed files |
|---|---|---|---|---|
| Sonnet | 9 of 9 | 8 of 8 | 9 of 9 | 0 of 4 |
| Haiku | 9 of 9 | 8 of 8 | 9 of 9 | 0 of 5 |

Each came with what was asked for in `.vibegarden/asked/` too, and no older note was edited. Two requests more changed nothing, rightly without a note: the app did it already, or had no such button.

## Whether it is right

Two readers (agents) held the 101 lines the garden shows of these notes against the code of both versions. They weren't told what was being tried, which model wrote a line, or how late in a conversation.

| | Lines | Right | Vague | Noise | Wrong |
|---|---|---|---|---|---|
| Requests 1 to 4 | 30 | 25 (83%) | 1 | 2 | 2 |
| Requests 5 to 8 | 33 | 30 (91%) | 0 | 2 | 1 |
| Requests 9 to 12 | 38 | 33 (87%) | 2 | 1 | 2 |
| All | 101 | 88 (87%) | 3 (3%) | 5 (5%) | 5 (5%) |
| Sonnet | 55 | 51 (93%) | 2 | 1 | 1 |
| Haiku | 46 | 37 (80%) | 1 | 4 | 4 |

- **They get no worse as a conversation goes on.**
- **The five wrong ones are like those before:** two say a shortcut is ignored while any dialog is open, and some dialogs aren't counted; one says an error is shown, of code that makes the page fail as it opens; two have the old state wrong.
- **By the rules alone,** 28 of the 52 changes have no line at all.
- **What the notes leave out** is what the agent didn't know it had done, again. The readers named something for 19 of the 52.

## What it led to

A sentence over 240 characters was cut in the middle of a word, with nothing to show it. It ends at a word now, with “…”.

## What this doesn't tell

- **Only Claude Code,** still. No other coding agent is installed where this was run.
- **No conversation was long enough to be summarized.** Claude Code reads its instructions again then, which wasn't seen here.
- **Three apps, one reader a line.** The differences between the models, and between early and late, are of a few lines.
- **The apps were not run,** by the agents or by the readers.
