# Changes: the app's history, rebuilt from what made it

Status: built 14 December 2026 (unreleased): the engine (`src/transcripts.mjs`, `src/archive.mjs`, `src/changes.mjs`, `npm run lab -- changes`), the garden building it (`src/garden.mjs`) and the list down the left of the tree (`src/viewer/changes.js`).

## Why

The product page's journey 2B wants a list down the left of the garden: every change made to the app, when, and the prompts that made it, each opening to the pages it changed. The history has to be rebuilt the way the sitemap and the pictures are: from what is on the machine, the same answer every time, with no model in the loop. The label a person reads is deterministic too; a summary written by a model may come later as a layer over it.

## What a change is

- **A turn of the coding agent that edited the app**: from a prompt of the person's until their next prompt in the same session. A prompt whose turn edited nothing (a question, "commit this", a look around) belongs to the change before it in its session, or, before the session's first change, to the one after: a change has one prompt or many. A turn that edited only through the shell joins instead the next commit that turns don't explain and that changed a file its commands name. A prompt with no change to join is not in the history.
- **A commit, where turns don't explain it.** A commit is a first-parent step of the current branch, a merge folded into one step, as the lab's history index has it. It is explained when every file it changed holds, byte for byte, what the last turn that landed it left there. An explained commit is not an entry of its own: its turns stand for it. A commit that isn't explained (an app built in Lovable, one with no transcripts on this machine, edits made through the shell, a hand edit after the agent) is the change, and the turns that landed in it give it their prompts, so no line is counted twice.

## Where it comes from

| Source | What it gives |
|---|---|
| Git | Every step's files, lines added and removed, date, subject, who made it (`whoMade`); the exact code at each commit |
| Claude Code's transcripts, `~/.claude/projects/<folder>/<session>.jsonl` | The person's prompts (time, words, branch; rules in `src/transcripts.mjs`), and each Edit and Write with its hunks (`toolUseResult.structuredPatch`) |
| Claude Code's checkpoints, `file-history-snapshot` lines and `~/.claude/file-history/<session>/<backup>` | The whole content of every file Claude Code's own tools touched, at every prompt: what its rewind restores |

Measured on this repository (2026-12-14): 425 checkpoint entries, 395 backups on disk, 30 empty (a file that didn't exist yet), none missing; hunks on all 127 edits; the whole content on only 9 of 47 Edit results, so checkpoints, not results, give content. A snapshot at a prompt names a backup of every file the session touched so far, as it was then; a file first touched in a turn gets its backup (or none, for a new file) in a `file-history-delta` line. A turn's files start as the snapshot at its prompt (or its first-touch backup) and end as that start with its hunks applied (a Write's content replaces it): the agent's own work. The snapshot at the next prompt holds that plus anything the person changed by hand in between, so it stands in only where the hunks don't apply.

Edits made through the shell (`sed`, a heredoc) are in neither: they show only in the next commit, which then isn't explained and becomes the change. No builder puts the prompt in git: Lovable writes one commit a reply with its own summary as the subject (44 of the lab mirror's 132 commits say only "Changes").

## Rebuilding a change's code

Each change carries a recipe for the app as it stood after it:
- a commit: its sha;
- a turn: a base commit and the files that differ from it, each by the git hash of its content. The base is the newest commit that holds every file the turn (or an earlier turn of its session since that commit) started from, at exactly that content, and none of the files it created. A turn whose starting point no commit or earlier turn holds says it can't be rebuilt, and why. On this repository 34 of 39 turns start from known content.

A recipe is what the pictures of past states (journey 1.3) will build from, with `stash/src/copy.mjs`.

## The archive

Transcripts and checkpoints are Claude Code's, and it deletes them (after 30 days by default): nothing here predates 12 December. So Vibegarden copies what it uses into the output folder the first time it sees it, and builds the history from its copy and git alone:

```
~/.vibegarden/<repo>/changes/
  sessions/<session>.json   the session's prompts and turns: words, times, branch, hunks, checkpoint names
  blobs/<git hash>          the content of each checkpoint backup of a file in the app, named by its git hash
  changes.json              the history, written in a fixed order
```

A session's file only grows: a line seen once is kept even after Claude Code drops it. Only files inside the app are copied, never a file git ignores. `changes/`, not `history/`: an output folder from before the stash may hold an old `history/` that nothing reads. Built again from the archive and the same git, `changes.json` is the same bytes.

The archive is local, like saved sign-ins: Vibegarden reads `~/.claude` and writes only its own output folder. Prompts can carry anything a person typed, so they never leave the machine, and a builder's preview reads no transcripts. `VIBEGARDEN_PROMPTS=0` turns reading them off.

## The label

Deterministic, in this order:
1. A commit's subject, unless it says nothing (`SAYS_NOTHING`: "Changes", "Work in progress", …). A pull request merged on GitHub ("Merge pull request #7 from sam/faq") is labelled by its title, the first line of the merge commit's body.
2. The first sentence of the change's lead prompt, a leading "ok," or "yes," dropped, cut at 80 characters on a word. The lead is the prompt whose turn made the change; a commit's lead is the first prompt of the turns it took, else the first shell-only prompt that named its files. When the lead is a short reply (fewer than four words once a leading "ok" is dropped: "continue", "ok to all", "lets start working"), the lead of the session's change before it, else the latest ask folded into this change before it.
3. What it changed: "Changed /pricing, /plans", as the lab index labels a silent commit (`labelOf`).

## changes.json

```js
{
  version: 1,
  changes: [{                       // newest first
    id,                             // "commit:<sha>" or "turn:<prompt uuid>"
    kind: "commit" | "turn",
    at,                             // a commit's date; a turn's last edit
    label, labelFrom: "subject" | "prompt" | "files",
    added, removed,                 // lines
    files: [{ path, added, removed }],
    prompts: [{ id, at, text, agent }],  // oldest first; none for a commit no turn landed in; agent "claude-code"
    commit?,                        // a turn: the commit that landed it, once one has
    commits?,                       // a commit step: the commits a merge folded
    by?,                            // whoMade, for a commit
    pages, shared, parts, pagesBehind,   // whatChanged, with today's scan
    recipe: { commit } | { base, files: { path: hash | null } } | { cannot: "reason" }
  }]
}
```

## In the garden

The garden builds the history after the tree is drawn, as a step of its own ("Reading the history of changes" in the timings), so the tree never waits for it: it copies new sessions into the archive, builds `changes.json`, and puts the history on the graph as `graph.changes` (`changesForGraph`: no recipes, a prompt cut at 1,200 characters). It builds again after a change to the code, and when git's HEAD log or a session's transcript changes (looked at every five seconds), one build at a time; a snapshot goes out only when what the graph shows changed. The saved file of a bare `vibegarden` waits for it. A builder's preview reads no transcripts: its history is git's alone. Besides the person's own Claude home, it reads any listed in `VIBEGARDEN_CLAUDE_HOMES`: the lab puts a recorded session there (`npm run lab -- session <name>`), so the person's `~/.claude` is never written.

Each change carries, beside its pages, what it did to each (`byPage`): the page's own files it changed, and the changed parts the page uses (the code behind it).

## The list

A list down the left of the tree, **Changes**, newest first, for journey 2B's three levels:

- **The change**, at rest: its label on up to two lines, then "5 min ago · +231 −8 · 3 prompts". The time keeps current as the other times do.
- **Opened** (a click on it; one open at a time): its prompts, oldest first, each led by the mark of the agent it was typed to (`agent`: Claude Code's spark, in its own colour: a logo, not a status, so it takes none of the garden's colours) and with when it was asked, a long one cut to six lines with **Show all**; who made it ("by Claude Code") or "Not committed yet", and the commit; then **Pages**, each page it changed or changed the code behind, by name and address. A change no page holds says "In the code: …" as Details does.
- **A page opened** under a change: **On the page**, the page's own files the change touched, each with its +/−; **Code behind it**, "This page uses /api/plans." for each changed part it uses; **Open the page**, which opens it as a search result does (in a journey that has it). Hovering a page there lights its node on the tree, in a person's view, as hovering its label does.

It sits left of the tree, under the trail, the camera framing the tree in what is left; its button **Changes** is first in the row at the top left. It is there in everyone's view and a person's, and steps aside while a page is open (Details has the right). On a wide screen it starts open the first time a garden has changes; after that it stays as the person left it (`localStorage` `vibegarden:changes`). On a medium screen it starts closed; on a phone it is a sheet over the dock, like Details. A garden with no changes (outside git, or a folder with no commits) has no list and no button.

The list draws nothing on the tree: no marks for changed pages, which would be a second meaning for a node. Lighting a page's node under the pointer is the hover's own meaning.

## Checks

- Unit: a transcript, checkpoints and a temporary repository built in the test: a turn explained by its commit, a commit with a shell edit it doesn't explain, a question folded into the next change, a short reply led by the change before, a session's last turn, a merge folded.
- The lab's app, built in Lovable: its 60 steps, every one a commit change, labelled from its subjects, against an expected answer (`npm run lab -- changes`).
- Real Claude Code sessions recorded once in the lab against the lab's app, their transcripts and checkpoints kept under `lab/sessions/`, as the known answer for turns: between them a question, an edit and a short follow-up, a commit, a shell edit, a hand commit, a shared part of the page, a backend function, two commits from one prompt and an edit left uncommitted.

## Left for later

- A summary written by a model, over the deterministic label.
- Pictures of each change's state, and before and after.
- Prompts from Lovable (its MCP), Codex and Cursor.
- Pages from the scan at each change's own commit, as the lab index does, instead of today's (slow: a checkout and scan a step).
