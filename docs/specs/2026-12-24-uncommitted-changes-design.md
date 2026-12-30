# Every edit in Changes before it is committed

Status: built 24 December 2026, released in 0.6.14.

Since then: the hook's turn also keeps how every uncommitted file stood as the prompt was sent (`stood` in `keepTurn`), and a turn may be kept before it ends (`turnSoFar`). A prompt that starts from what another session or a hand edit left uncommitted is rebuilt from that, where it used to say "It started from code no commit holds" ([before and after in the agent's chat](2026-12-30-shots-in-chat-design.md#found-on-the-way)).

## Why

Changes listed an edit before its commit only when Claude Code made it with its own edit tools, in a session started in the app's folder: those are the edits its checkpoints keep. Everything else waited for a commit: an edit made through the shell, a hand edit, another agent's (Cursor, Codex, a session started in a parent folder), files a builder synced. The person saw the agent finish and the list stay as it was. The aim: every edit that changes what a page shows, or the code behind one, is in the list with its before and after as soon as it is made, with the pictures as reliable as a commit's.

## What makes a comparison reliable, kept as it is

A side of a comparison is never the live folder. It is a commit, checked out in a worktree of its own, with saved files laid over it, each named by the git hash of its content and checked against it as it is written (`overlay`, `src/change-copy.mjs`). That version is started on its own port, its pages opened and frozen, and what they showed kept by what they were made from. A prompt's recipe already worked this way: `{ base, before, files }`. Nothing here changes how a version is run, opened or compared. What is new is where the saved files come from.

## The working tree, saved

`src/working-tree.mjs` saves the files that differ from HEAD, the way the archive saves checkpoints:

- `git status` lists every file git doesn't ignore that differs from HEAD, untracked ones too, under the folder the garden reads. Each is read whole and kept in `changes/blobs/` by its git hash (binary files too); a file that was removed is `null`.
- `changes/working.json` holds HEAD's commit, those hashes, each file's lines added and removed against HEAD, and when that state was first seen. It is written only when it says something else.
- A file over 2 MB, or more than 1,500 files, isn't kept. Where one of them is the app's own code (`matters`), the change says it can't be rebuilt, and why; anything else (an archive left in the folder, a large generated file) is left out of both sides.
- A file's hash is kept in memory by its size, modification time and inode, so saving again reads only what changed.

The list is built from git and the archive alone, as before: from the same archive and git, `changes.json` is the same bytes. A `working.json` saved at another HEAD than today's is not read (a commit came in meanwhile): the next save follows.

## The row: Not committed yet

`buildChanges` lists the saved working tree as one change, `kind: "working"`, id `working:<HEAD>`:

- **Its files** are the uncommitted ones no prompt explains. A file whose content is what the last uncommitted turn that edited it left there is that prompt's, listed under it as before. A file someone changed after the agent (a hand edit on top), or that no turn edited, is the row's.
- **Its recipe** is `{ base: HEAD, before, files }`. After: every uncommitted file as it is. Before: the same, but each of the row's own files as it was before it: as the prompt that edited it last left it, else as HEAD has it. The other uncommitted files are on both sides, as they are on a prompt's, since the row's files may import them.
- **Who made it**: the person, by git's `user.name`, else "You". It is said "Not committed yet", as an uncommitted prompt is. Its label is what it changed (`labelOf`): "Changed Home, Pricing".
- **When**: the newest modification time of its files when the state was first seen, so it sits in the list where the edit was made.

As soon as the files are committed the row goes and the commit is listed in its place. Its pages are compared from the very same files, so nothing is opened again (`change-files.mjs`).

## When it is saved

In the garden (`src/garden.mjs`), whichever host runs it (a bare `vibegarden`, the Vite plugin, the Next route):

- before every read of the history, so a list is never built from an old save;
- after a change to the app's files the host heard, once the folder has been quiet for 1.5 s, so a burst of saves is one save and one comparison;
- on the history's five-second look, which already notices a commit or a prompt: a file the host's watcher doesn't hear (one in a hidden folder) is still found there.

A save that says nothing new starts nothing. One that does reads the history again; the row's recipe is new, so the comparison looks at it again, as it does for a prompt that gained edits (`lookAgain`), and drops what it found for the state before. A comparison already running finishes first: a burst of saves is compared once, at its end.

## Shell edits under their prompt: the hook's turns

With the Claude Code hook in place (`vibegarden init`), a prompt's edits are known however they were made: the hook notes the uncommitted files as the prompt is sent (`src/turn-start.mjs`) and again as the turn ends (`src/turn-end.mjs`). The turn's end now also keeps, in the archive, `changes/turns/<session>.json`: for each file the turn changed, its content before and after, by hash, the start of a clean file read from the commit the turn began on. The list reads it for a prompt that ran the shell: each file it changed that its own edit tools didn't name joins the prompt, with that start and end. Such a prompt is listed before its commit like any other, with its recipe, and lands in its commit as the others do. A turn belongs to the last prompt of its session sent before it ended, and not long before it began. A prompt sent from the garden ([send to your agent](2026-12-24-send-to-agent-design.md)) reaches the session by a notification, which no hook notes: its turn begins at the Stop before. Without the hook the edit is in the row until it is committed, as an edit by hand is.

## Left out

- Prompts from a session started in another folder are not matched to the app. Their edits are in the row.
- The row isn't split by time: the edits of an afternoon not yet committed are one change, compared once at its end. A prompt still splits them where it explains its own.
