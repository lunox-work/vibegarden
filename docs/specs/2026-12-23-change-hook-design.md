# A line when a turn changes the app: the Claude Code hook

Status: built 23 December 2026, released in 0.6.13. Tried on three apps with real sessions: [the run note](../runs/2026-12-23-claude-code-hook.md).
Since then: the hook keeps every file a turn changed, before and after, in the archive (`changes/turns/`), so Changes lists a shell edit under its prompt before it is committed, and the line links to that prompt where the turn ran the shell: [Every edit in Changes before it is committed](2026-12-24-uncommitted-changes-design.md).

Since then (24 December 2026): Changes shows [five changes](2026-12-23-five-stops-design.md), so the link opens a change only while it is one of them; an older turn's shows the tree. A second hook waits for what the person sends from the garden, and is the one that speaks to the agent ([send to your agent](2026-12-24-send-to-agent-design.md)).
Since then (24 December 2026, later): a change made once the five are ready is added and stays, so its link keeps working ([fixed five](2026-12-24-fixed-five-design.md)).

It brings back a Claude Code hook. The hooks of 0.5.0 were set aside on 12 December ([stash](../../stash/README.md)): they held the agent to recording each change, by refusing edits and sending it back at the end of a turn. This one refuses nothing, sends the agent back for nothing and says nothing to it. It tells the person.

## Why

Changes shows what an agent did to a page, before and after. Someone who works in Claude Code only learns that by going to look. The moment to say it is when the turn ends, and only when there is something to look at.

## What the person sees

One line, under the agent's reply:

> Vibegarden: edited Checkout and Cart. See it on the tree: http://localhost:5173/vibegarden/#change=4f1c2d3e

Where no garden of this app is running:

> Vibegarden: edited Checkout and Cart. To see it on the tree, run: npm run dev, then open /vibegarden

That is an app `init` set up, whose garden is in its own dev server (`pnpm dev`, `yarn dev` or `bun run dev` by its lockfile); in any other it is `npx vibegarden`. In a monorepo it starts with `cd apps/web && `.

- It names pages as the tree does, and says **added**, **removed** or **edited**. Three things at most, then "and 4 more pages".
- Something behind a page is named by what it is: a rule by its line in Changes ("Title max length: 20 → 30"), a migration by what it does ("Orders: new table"), else the API route, function, table, server action or database schema, and the pages that use it. Shared code that no page draws is named by its file ("edited price.ts, behind Home and Pricing"), and so is the file that holds the routes ("edited App.tsx, round every page").
- It never says there is a before and after. The garden may turn out not to have one: the version may not start, the page may look alike. The page the link opens says which.
- A turn that changed none of these says nothing.

## How it is decided

Nothing asks a model, and nothing depends on what the agent says it did.

1. **As a prompt is sent** (`UserPromptSubmit`) the hook notes the commit and the content of every uncommitted file that could matter. Files changed before the turn are therefore not the turn's.
2. **As the turn ends** (`Stop`) it reads the same again. A file changed if its content differs, however it was edited: by an edit tool, the shell, a subagent, committed in between or not. Commits made before the turn and pulled in during it don't count.
3. Docs, tests, stories, generated files and configs are left out, and so is a file that reads the same once formatting, comments and types are set aside (`sameShape`, `src/change-formatting.mjs`).
4. Where the turn ran no shell and no tool that may write unseen, only files its edit tools named count: one the person saved meanwhile is not the agent's.
5. What is left goes through the code that decides what Changes lists: the scan and `whatChanged` for pages and parts, `pagesBetween` for pages that are new or gone (the app before the turn is read from the noted contents, with nothing checked out), and `createRules` for rules and migrations.

The scan is only read when step 4 leaves something, so a question costs two reads of git.

Rules are read last, and only until 6 seconds in: on a machine that is slower than that the line says the pages and leaves the rule out.

**What `whatChanged` missed.** Five gaps in Changes itself showed up, and are fixed there, so the list and the hook agree:

- an app in a folder of its repository (`apps/web`) had no pages on any change;
- the global stylesheet, and a header mounted in `App.tsx` round the router, are on every page and were on none;
- a Vite app with no router had one page that nothing belonged to;
- a layout the framework finds by its name (Next.js's `app/layout.tsx`, SvelteKit's `+layout.svelte`), with the header and styles it brings, was on no page;
- SvelteKit's `+page.server.ts` and `+page.ts` weren't their page's own.

**What comparing missed.** A prompt is listed as soon as it is typed. The garden found nothing to compare in it then, and counted it as looked at for good, so the edits that followed were never compared: "No visible changes" on most turns of a garden already open. What a change held is now part of whether it was looked at (`lookAgain`, `src/visual-history.mjs`).

**What `init` missed.** A `next.config` with something spread into its object was left alone. The garden was then answered behind the app's middleware, whose Content-Security-Policy left it empty. A spread whose object is written there is read through, and `withVibegarden` goes round the export even where the list of external packages can't be written to.

## The link

`#change=<8 characters>` names the prompt, or the commit where the turn edited through the shell and committed. The viewer waits for that change to come in, then opens it as a click on it in Changes does: on its first page, before and after, else at its card in the list. A turn that edited through the shell and committed nothing has no change in the garden yet, so its link is `#open=/checkout`, the page as it is now.

The garden is found by asking the place it answered last, then the local servers that work in the app's folder, for `/vibegarden/status.json`, which names the app the garden is of.

## Never in the way

- Every path ends with exit 0, and nothing is printed but the line. An error, a missing `vibegarden` or a missing `node` is silence.
- It takes about a second (3 to 8 in an app of 400 files), and gives up in silence after 12, which only a machine with far more work than cores reaches.
- `systemMessage` is shown to the person and isn't given to the model ([hooks reference](https://code.claude.com/docs/en/hooks)). Nothing is returned that continues the turn.
- It writes only in the garden's output folder (`turns/`), which holds the noted contents for a week, readable by the person alone. Only files the app is made of are noted, never `.env`.

## Setting it up

`vibegarden init` adds one entry to `UserPromptSubmit` and one to `Stop` in the repository's `.claude/settings.json`, beside the person's own. Run again it updates them in place. It takes out 0.5.0's four. A file it can't read as plain JSON is left alone, with the reason. Never with `--preview`.

Turning it off: `vibegarden init --no-hook` takes it out, for everyone who shares the file. `VIBEGARDEN_HOOK=0` in the environment (or under `env` in `.claude/settings.local.json`) silences it for one person.

Claude Code reads a repository's `.claude/settings.json` only when started in that folder, so in a monorepo it speaks when Claude Code is started at the root.

## Left out

- The bubble doesn't announce a change. The line reaches the person where they are already looking.
- The line isn't repeated, and doesn't wait for the comparison: that takes about ten seconds, and the turn would be held for it.
- Another coding agent's hooks (Cursor, Codex).
