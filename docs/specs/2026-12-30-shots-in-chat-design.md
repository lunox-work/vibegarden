# Before and after, in the agent's chat

Status: proposed 30 December 2026. Not built.

## Why

The README's second picture shows a coding agent taking before and after screenshots in its own chat, then ending with a link to the garden. Only the link is real. The garden makes a before and after of each changed page, but the chat never has them: a person has to follow the link to see one.

The aim: when an agent has changed what a page shows, its chat holds the before and after, and ends with the link.

## What the person sees

1. Their prompt, and the agent's edits, as now.
2. The before and after of the pages it changed, three pages at most.
3. The agent's own last words.
4. The line of the [Claude Code hook](2026-12-23-change-hook-design.md), unchanged: "Vibegarden: edited Pricing and Home. See it on the tree: http://localhost:5173/vibegarden/#change=4f1c2d3e"

How the pictures show depends on where the agent runs. The agent picks by what it has, so the command needn't know where it is:

| The agent | What it does |
|---|---|
| has a tool that sends files to the person (`SendUserFile` in Claude Code) | sends the pictures with it |
| has none (a terminal, Codex, Cursor) | links to the files in its last reply |

Tried on 30 December 2026, before anything was built:

| Case | What happened |
|---|---|
| VS Code, a picture sent with `SendUserFile` | a row "Send pair.jpg" with its caption, the name a link. The person said this is enough |
| A terminal, the picture's data printed by a command typed with `!` | a screen of raw text, no picture. So the command never prints a picture's data |
| The desktop app, Codex, Cursor | not tried |

Before and after come together, after the edits. Which pages a change touches is known only once it is made, and the garden rebuilds the page as it was from git and the saved files, so nothing has to be taken first and no edit waits.

## How it works

**The note asks.** The marked note `init` writes for the coding agent (`src/agent-instruction.mjs`) gets a third step, after the file that says what changed:

> **3. Before you say you are done:** if a page looks different now, run `npx vibegarden shots` in this folder and do what it says. If it fails or says there is nothing to show, go on without it.

In a builder's preview (`--preview`) the step is left out: there is no garden there that a command can ask. The hooks stay as they are: they say nothing to the agent and hold up no turn.

**The command**, `vibegarden shots` (`src/shots.mjs`):

1. finds the app's running garden as the hook does (`src/garden-address.mjs`);
2. asks it for the pictures of this session's change, naming the session by `CLAUDE_CODE_SESSION_ID` where there is one;
3. prints what to do, in plain text, and always exits 0.

```
Before and after of 2 pages:
  Pricing  /Users/…/shots-in-chat/4f1c2d3e/pricing-before.png
           /Users/…/shots-in-chat/4f1c2d3e/pricing-after.png
  Home     /Users/…/shots-in-chat/4f1c2d3e/home-before.png
           /Users/…/shots-in-chat/4f1c2d3e/home-after.png
Show them to the person: send these files if you have a tool that does, else link to each in your last reply. Don't open them yourself.
```

**The garden's side**, `POST /vibegarden/shots` (`src/host/shots.mjs`):

- **Which change.** The one of the session's last prompt, where the list has it with files. Else the row "Not committed yet", which is where a shell edit stands until the turn ends ([spec](2026-12-24-uncommitted-changes-design.md)). That row may hold the person's own edits too, so the command then says "of everything not committed yet".
- **Which pages.** Those whose before and after differ to look at, the likeliest first, as Changes orders them. Three at most, then "and 4 more in the garden". A new page has only an after, and a removed one only a before.
- **The pictures** are the kept comparison's own frozen pages, drawn by `shotOf` (`src/change-capture.mjs`). Nothing is opened again, and no second way of taking a picture is added.
- **Where they go:** `<out>/shots-in-chat/<change>/`, in Vibegarden's output folder and never in the app, readable by the person alone. Folders older than a week are removed, as old turns are.

**Waiting.** The garden saves the files, compares the change and answers as soon as the pair is there, 20 seconds after it was asked at the latest. It answers with the pages that are ready by then. A comparison under way goes on, and the garden shows it when it is done.

## What it says when there is nothing to show

| Case | The command prints |
|---|---|
| No garden is running | No garden is running, so there is no before and after. |
| Not ready in 20 seconds | The before and after isn't ready yet. It will be in the garden. |
| Every page looks the same | No page looks different. |
| Only pages opened with the person's sign-in | These pages were opened with the person's sign-in, so their pictures stay in the garden. |
| A version couldn't be opened | The garden's own reason. |

No case fails the agent's work, and none is retried.

## What leaves the computer

A picture sent with `SendUserFile` can leave this computer: in the trial it was given an id of Claude's file service. So:

- A page opened with a person's own sign-in never becomes a file here. How a side was opened is only part of the hashed key it is kept under today (`openedAs` in `src/visual-history.mjs`), so nothing can read it back: the kept side is to say it in words too (visitor, demo login or sign-in). A pair with a side opened by sign-in is left out, and so is one that doesn't say, which is every one kept before this is built.
- A page opened as a visitor or with a demo login may be sent. A visitor's page shows what the app's dev server shows anyone.
- The files hold nothing else: no address, prompt or code. Their names are the page's name.
- `"shots": false` in the settings leaves the step out of the note and turns the command off, for an app whose public pages are secret too.

The README says the prompts Vibegarden lists never leave the computer. That stays true. The README and the guides say of the pictures that the agent may send them to the person through its own service.

## Who may ask

The request writes files and starts work, so not every page on this machine may make it. The garden writes a token to `<out>/shots-in-chat/token`, readable by the person alone, new at each start. The command reads it there and sends it in `x-vibegarden-shots`. A request that has an `Origin`, which a browser's has, is refused. Never in a builder's preview.

## Permission to run it

Claude Code asks before it runs a command it wasn't allowed. **To be agreed at review:** `init` adds the one rule `Bash(npx vibegarden shots)` to `permissions.allow` in the `.claude/settings.json` it already writes its hooks to, and lists the file as changed.

- The rule names the whole command, with nothing after it, so it allows nothing else.
- `init --no-hook` leaves it out and takes it out.
- Without it, everything else here is the same, and the person is asked once in each project.

## Evidence

The pictures are what a browser saw in both versions, so they may be shown as observed. A page opened with a demo login or sample rows says so beside its name in the command's text, as the garden does over the page.

## Left out

- **Taking the before first.** It would hold up every prompt, for pages not yet known, and the garden has it anyway.
- **Waking the agent when the pair is ready.** The garden can ([send to your agent](2026-12-24-send-to-agent-design.md)), but it would start a turn after every change.
- **Holding the turn open from the hook.** The hooks refuse nothing and send the agent back for nothing.
- **Drawing the picture in a terminal** out of coloured blocks: too coarse to read a page by.

## Risks

- **The agent may not run it.** Nothing holds it to the note. Then the chat has the link alone, as today.
- **Slow apps run out of the 20 seconds.** A before and after has taken 5 seconds after a turn on one app and well over a minute on others. For those the chat says it is on its way, and the link is what shows it.
- **An app set up before this** has the old note until `init` is run again.

## Checks

- **The command** (`test/shots.test.mjs`), against a made-up garden: each line of the table above, exit 0 for all, a session with no id, a garden of another app, and an answer that never comes.
- **The garden's side:** a prompt's change, the uncommitted row, three pages of five, a new page, a removed page, and a pair opened with a sign-in, whose files must not exist. No token, a wrong one and a request with an `Origin` are refused.
- **`init`:** the step in the note, none with `--preview` or `"shots": false`, the rule added and taken out, and the person's own rules left as they were.
- **Real sessions**, on the made-up app: VS Code and a terminal, then the desktop app. Whether the agent ran the command, what showed, and what it added to the turn's time, over at least ten prompts, go in a note in `docs/runs/`.

## Docs, once it is built

- The README's second picture and its alt text: one step, "Took before and after screenshots", after the edits, in place of the two there now.
- `docs/guide/init.md` (the note, the rule), `docs/guide/changes.md`, `docs/guide/command.md` (`shots`), `docs/guide/settings.md` (`"shots"`), `docs/words.md` (the command's sentences), `docs/architecture.md` (the two new files, the request) and the rule on what `init` may edit in `AGENTS.md`.
