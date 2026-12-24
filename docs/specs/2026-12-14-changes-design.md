# Changes: the app's history, rebuilt from what made it

Status: built 14 December 2026, released in 0.6.0: the engine (`src/transcripts.mjs`, `src/archive.mjs`, `src/changes.mjs`, `npm run lab -- changes`), the garden building it (`src/garden.mjs`) and the list down the left of the tree (`src/viewer/changes.js`).
Since then: **Open the page** compares historical HTML in the local garden. See [Changed pages side by side](2026-12-15-changed-page-comparison-design.md).
Since then: the same day, the list's top level became the prompts themselves, each saying whether it changed the code, in place of changes grouping a reply with the questions around it (`changes.json` version 2); then it became a chat, oldest at the top, with GitHub's mark on commits and a box for the next prompt whose sending is not built yet, counting pages, not lines, and counting a page when anything it shows changed, a header in its layout included. This record says so throughout.
Since then: what isn't committed is saved into the archive and listed as **Not committed yet**, and the hook's turns give a prompt the files its shell changed: [Every edit in Changes before it is committed](2026-12-24-uncommitted-changes-design.md).
Since then: the list reads by day and by maker, its pages are the buttons that open before and after, and the newest change is a message under the button while the list is closed: [See what changed](2026-12-16-see-changes-design.md), in place of "The list" below.

## Why

The product page's journey 2B wants a list down the left of the garden: every prompt typed to the coding agent, when, and whether it changed the app, each opening to the pages it changed. The history has to be rebuilt the way the sitemap and the pictures are: from what is on the machine, the same answer every time, with no model in the loop. The label a person reads is deterministic too; a summary written by a model may come later as a layer over it.

## What an entry is

- **A prompt**: every prompt the person typed to the coding agent in the app, from that prompt until their next in the same session, whether or not its reply changed the code. A question, "commit this", a look around: each is an entry that says it changed nothing. A turn's files are those its own tools edited; a turn that edited only through the shell takes instead the files its commands name in the next commit that turns don't explain, where no turn landed them.
- **A commit, for what no prompt made.** A commit is a first-parent step of the current branch, a merge folded into one step, as the lab's history index has it. Each file a turn edited is landed in the first step after it that changed the file. A step whose every file a prompt landed is no entry of its own: its prompts stand for it. A step with files no prompt landed (an app built in Lovable, one with no transcripts on this machine, a hand commit) is an entry with those files alone, so no line is counted twice. A hand edit on top of the agent's in the same file, before a commit, is counted with the prompt.

A step is *explained* when every file it changed holds, byte for byte, what the last turn that landed it left there; a shell-only prompt looks only in steps that aren't.

## Where it comes from

| Source | What it gives |
|---|---|
| Git | Every step's files, lines added and removed, date, subject, who made it (`whoMade`); the exact code at each commit |
| Claude Code's transcripts, `~/.claude/projects/<folder>/<session>.jsonl` | The person's prompts (time, words, branch; rules in `src/transcripts.mjs`), and each Edit and Write with its hunks (`toolUseResult.structuredPatch`) |
| Claude Code's checkpoints, `file-history-snapshot` lines and `~/.claude/file-history/<session>/<backup>` | The whole content of every file Claude Code's own tools touched, at every prompt: what its rewind restores |

Measured on this repository (2026-12-14): 425 checkpoint entries, 395 backups on disk, 30 empty (a file that didn't exist yet), none missing; hunks on all 127 edits; the whole content on only 9 of 47 Edit results, so checkpoints, not results, give content. A snapshot at a prompt names a backup of every file the session touched so far, as it was then; a file first touched in a turn gets its backup (or none, for a new file) in a `file-history-delta` line. A turn's files start as the snapshot at its prompt (or its first-touch backup) and end as that start with its hunks applied (a Write's content replaces it): the agent's own work. The snapshot at the next prompt holds that plus anything the person changed by hand in between, so it stands in only where the hunks don't apply.

Edits made through the shell (`sed`, a heredoc) are in neither: they show only in the next commit, which then isn't explained; the prompt takes the files its commands name there. No builder puts the prompt in git: Lovable writes one commit a reply with its own summary as the subject (44 of the lab mirror's 132 commits say only "Changes").

## Rebuilding a change's code

Each entry that changed the code carries a recipe for the app as it stood after it:
- a commit, or a shell-only prompt: the commit's sha;
- a prompt: a base commit and the files that differ from it, each by the git hash of its content. The base is the newest commit that holds every file the turn (or an earlier turn of its session since that commit) started from, at exactly that content, and none of the files it created. A file the turn left alone but its session had changed since that commit, from the checkpoint at its prompt, is laid over both sides: the turn's own files may import from it. A turn whose starting point no commit or earlier turn holds says it can't be rebuilt, and why. On this repository 34 of 39 turns start from known content.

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

A prompt is shown in its own words. A commit's label is deterministic, in this order:
1. Its subject, unless it says nothing (`SAYS_NOTHING`: "Changes", "Work in progress", …). A pull request merged on GitHub ("Merge pull request #7 from sam/faq") is labelled by its title, the first line of the merge commit's body.
2. What it changed: "Changed /pricing, /plans", as the lab index labels a silent commit (`labelOf`).

## changes.json

```js
{
  version: 2,
  changes: [{                       // newest first
    id,                             // "prompt:<prompt uuid>" or "commit:<sha>"
    kind: "prompt" | "commit",
    at,                             // when the prompt was typed; a commit's date
    text, agent,                    // a prompt: its words, who it was typed to ("claude-code")
    label, labelFrom,               // a commit: "subject" | "files"
    added, removed,                 // lines
    files: [{ path, added, removed }],   // none for a prompt that changed nothing
    landed?, uncommitted?,          // a prompt: the commits its files landed in, oldest first; true while one isn't
    commits?,                       // a commit step: the commits a merge folded
    by?, subject?, url?,            // a commit: whoMade, its subject, its web address (commitUrl; a clone of a mirror on this machine follows the mirror's origin)
    pages, shared, parts, pagesBehind, byPage,   // whatChanged, with today's scan; not on a prompt that changed nothing
    recipe?: { commit } | { base, files: { path: hash | null } } | { cannot: "reason" }
  }]
}
```

## In the garden

The garden builds the history after the tree is drawn, as a step of its own ("Reading the history of changes" in the timings), so the tree never waits for it: it copies new sessions into the archive, builds `changes.json`, and puts the history on the graph as `graph.changes` (`changesForGraph`: no recipes, a prompt's words cut at 1,200 characters). It builds again after a change to the code, and when git's HEAD log or a session's transcript changes (looked at every five seconds), one build at a time; a snapshot goes out only when what the graph shows changed. The saved file of a bare `vibegarden` waits for it. A builder's preview reads no transcripts: its history is git's alone. Besides the person's own Claude home, it reads any listed in `VIBEGARDEN_CLAUDE_HOMES`: the lab puts a recorded session there (`npm run lab -- session <name>`), so the person's `~/.claude` is never written.

Each entry carries, beside its pages, what it did to each (`byPage`): the files it changed that the page shows, and the changed parts the page uses (the code behind it).

## Which pages changed

A page changed when a file it shows changed. What a page shows is what it reaches by its imports, from its own component and from the layouts it sits inside: the route scan records each route's layouts, pathless ones too (`<Route element={<AppShell />}>`, a route object with children, React Router's `layout()`), so a header in the app's shell is on every page under it. Of what a page reaches, a file counts when it draws something (a component or a style, `DRAWS`), or when the page owns it alone: a helper module many pages import (a date format, a query) changes no page's look by being edited. Plain `.js` components count only where a page owns them: their extension doesn't say they draw. On the lab's app, the header highlight changes all 29 pages, the job card's badge the 8 that list jobs, and a function no page calls none.

## The list

A list down the left of the tree, **Changes**, read as a chat: the oldest at the top, the newest at the foot, where it opens and stays as prompts come in, unless the person has scrolled up to read. For journey 2B's three levels:

- **The prompt**, at rest: the person's words in a bubble on up to three lines; under it, as the reply, the mark of the agent it was typed to (`agent`: Claude Code's spark, in its own colour: a logo, not a status, so it takes none of the garden's colours), "5 min ago ·" and the pages it changed: a cut log of the tree's wood (its bark, and the face, rings and pith a section's cut base shows, by day and night) and their count ("5 pages" on hover and to a screen reader), as a page is wood on the tree. Lines of code are not counted here: pages are what a vibecoder reads. A prompt that changed no page (a question, a function no page uses) is its bubble alone, muted, with no reply ("No pages changed" to a screen reader; its date on hover). A commit no prompt made is in the list only if it changed a page: its label on up to two lines, plain, over the mark of where it lives (GitHub's, in ink, where the commit has a GitHub address; git's elsewhere) and its time and pages. The time keeps current as the other times do.
- **Opened** (a click on it; one open at a time): a prompt's whole words; for one that changed the code, who made it ("by Claude Code") and its commit, or "Not committed yet"; a commit's maker and **See the commit** where it has an address; then **Pages**, each page it changed or changed the code behind, by name and address. A prompt that changed no page opens to its words alone.
- **A page opened** under it: **On the page**, the page's own files it touched, each with its +/−; **Code behind it**, "This page uses /api/plans." for each changed part it uses; **Open the page**, which opens it as a search result does (in a journey that has it). Hovering a page there lights its node on the tree, in a person's view, as hovering its label does.

At its foot, a box for the next prompt ("Type a prompt") with **Send**. Sending a prompt from the garden is not built: Send is blocked, says "Coming soon" beside it, and Send or Enter only light those words. The box is there so the list reads as the conversation it is, and so the place for the next step is already where the person looks.

It sits left of the tree, under the trail, a little wider than Details (up to 420 px) so a prompt reads as a message, the camera framing the tree in what is left; its button **Changes** is first in the row at the top left. It is there in everyone's view and a person's, and steps aside while a page is open (Details has the right). On a wide screen it starts open the first time a garden has changes; after that it stays as the person left it (`localStorage` `vibegarden:changes`). On a medium screen it starts closed; on a phone it is a sheet over the dock, like Details. A garden with no changes (outside git, or a folder with no commits) has no list and no button.

The list draws nothing on the tree: no marks for changed pages, which would be a second meaning for a node. Lighting a page's node under the pointer is the hover's own meaning.

## Checks

- Unit: a transcript, checkpoints and a temporary repository built in the test: a prompt explained by its commit, a shell edit taking the file its command names, questions and "commit this" changing nothing, a hand edit on top of the agent's, a session's last turn uncommitted, a merge folded.
- The lab's app, built in Lovable: its 60 steps, every one a commit entry, labelled from its subjects, against an expected answer (`npm run lab -- changes`).
- Real Claude Code sessions recorded once in the lab against the lab's app, their transcripts and checkpoints kept under `lab/sessions/`, as the known answer for turns: between them a question, an edit and a short follow-up, a commit, a shell edit, a hand commit, a shared part of the page, a backend function, two commits from one prompt and an edit left uncommitted.

## Left for later

- A summary written by a model, over the deterministic label.
- Pictures of each change's state, and before and after.
- Prompts from Lovable (its MCP), Codex and Cursor.
- Pages from the scan at each change's own commit, as the lab index does, instead of today's (slow: a checkout and scan a step).
