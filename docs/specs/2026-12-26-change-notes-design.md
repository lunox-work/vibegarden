# Change notes: the agent keeps track of what it changed

Status: the notes built 26 December 2026, released in 0.6.16. So is the replay, optional for each change.

Since then: the block also asks, before the work, for what the agent was asked for, in `.vibegarden/asked/` under the note’s own name, and each line of a note may point at one of those with `for` ([change lines, step 2B](2026-12-26-change-lines-design.md#b-as-built)). `init` writes `.vibegarden/.gitignore` to keep that folder out of git, the one thing Vibegarden writes in `.vibegarden/`.

Since then, too: before it writes the note, the agent is asked to read its whole change again for what it does beyond what was asked ([run](../runs/2026-12-28-change-notes-reread.md)).

Since then, a third step: before it says it is done, the agent is asked to run `vibegarden shots` and show the before and after in its chat ([spec](2026-12-30-shots-in-chat-design.md)).

Since then (1 January 2027), a last step: where the agent opens a pull request, it is asked to list in the description which pages look different and what the app does differently, from the notes the branch adds. Words alone, so it stays where `"shots": false` takes the pictures out. Not in a builder's preview ([the branch as one change](2027-01-01-branch-card-design.md)). It hasn't been tried with an agent yet.

## Why

Every change, past or new, is read by rules alone. Pictures catch most of what a page shows as it opens. Rules catch less of the logic: on 47 commits of twelve apps not seen before, a right line stood for 39% of what matters and none for 54% ([run](../runs/2026-12-26-logic-changes-on-real-commits.md)), and the last round of new rules moved that by a point. Nothing at all is seen of what shows only after a click: a dialog, an error, a second step.

The agent that makes a change knows what it changed. This asks it to keep track of both, for logic and for what a page shows.

## Decisions

- **Any coding agent.** Claude Code, Cursor, Codex, Lovable, Bolt, Replit and others. What they share is a file of standing instructions and the ability to write a file, so nothing here needs a hook, a shell or a key.
- **On by default, for new changes only.** Changes from before the notes, edits by hand and changes whose agent wrote no note are read by the rules, as now.
- **The rules always run.** A note adds to what they find. It never hides a line of theirs, except one that says no more than that a part changed.
- **An agent's word is not evidence.** Its lines are marked as the agent's, and never drawn as something a browser saw.
- **Nothing is enforced.** No edit is refused and no agent is sent back. A missing note is a change read by the rules. The recording 0.5.0 asked for held agents to it and made every change slower ([stash](../../stash/README.md)).
- **No new step or button for the person.** `init` sets it up; one setting turns it off.

## The note

One file for each change, `.vibegarden/changes/<date>-<a few words>.json` in the app's folder. One file each, so that parallel branches don't conflict.

```json
{
  "version": 1,
  "lines": [
    {
      "kind": "logic",
      "page": "/checkout",
      "says": "Free delivery starts at $50, was $75",
      "file": "src/cart/delivery.ts",
      "code": "subtotal >= 50"
    },
    {
      "kind": "visual",
      "page": "/checkout",
      "says": "A bar shows how far the cart is from free delivery",
      "file": "src/cart/DeliveryBar.tsx",
      "code": "<DeliveryBar left={50 - subtotal} />"
    }
  ]
}
```

- `kind` is `logic` (what the app does) or `visual` (what a page shows).
- `code` is copied from the changed code. For something removed, it is the code that went.
- `page` is left out where no page shows the change.

## The instruction

A short marked block that `init` writes in the file the agent reads:

| Agent | File |
|---|---|
| Lovable | `AGENTS.md` ([docs](https://docs.lovable.dev/features/knowledge)) |
| Replit | `replit.md` ([docs](https://docs.replit.com/references/project-setup/replit-dot-md)) |
| Bolt | `.bolt/prompt` ([docs](https://support.bolt.new/13fd971055d6801b9af4e965b9ed26e2)); an old page, to be tried before it is relied on |
| Claude Code | `CLAUDE.md`, or `AGENTS.md` where it imports it |
| Cursor, Codex, others | `AGENTS.md`; to be confirmed for each in its docs |

`AGENTS.md` is always written, in the app's folder: in a monorepo it names the notes' folder from the repository's top. There the same files at the top get a marked block of their own (`vibegarden:apps`), one line for each app set up, that sends the agent to the app's: it reads that one by itself only once it opens a file beside it, and a change may be all in another package. The whole block isn't repeated at the top, where a second app's would take the first's place. Where there is no `CLAUDE.md`, one that is only `@AGENTS.md` is written (not with `--preview`); one that doesn't import `AGENTS.md` gets the block itself. `replit.md` and `.bolt/prompt` are written only where the file is there or the project is that builder's. In a builder with no shell, the skill has the agent add the block as it sets the garden up.

The block says: when a turn changes what the app does or shows, read the whole change again, then write one new note; give each thing changed a line, logic and visual; copy the code exactly; write none for a refactor, a test or docs; add steps only where it takes a click to see the change; never edit an older note; put no key, password or personal data in it.

## The replay, where a change needs one

Most changes show as a page opens, or have nothing to see, and get no replay. Where it takes a click to reach the change (a dialog, an error, a second step), the agent may add the steps to its note:

```json
"replay": [
  { "goto": "/products/1" },
  { "click": { "role": "button", "name": "Add to cart" } },
  { "goto": "/checkout" }
]
```

- **Optional.** The agent decides, change by change. A note without steps is whole, and nothing says a replay is missing.
- **Steps:** `goto` (a path in the app; the first step is one), `click`, `fill`, `select`, `press` and `wait`, ten at most. A thing is named by `role` and `name`, `label`, `text` or `placeholder`. One step that can't be read leaves the whole replay out.
- **Where it plays:** in the copies of the two versions that before and after already runs, after the change's pages are compared. Never in the person's running app. Each page kept is played to from the start, so each stands alone.
- **What is kept:** the page as it is after each step that may show another, the last four of a change, not a video. Each is one more page of the change, so the outlines, Slider and Morph work on it.
- **What it shows:** a page the steps lead to is listed only where the two versions differ there, or where the steps work in one version alone, and the other says what it had nothing for ("There was no “Gift” to click."). Steps that show no difference, or that can't be played, are counted in the log and said nowhere: they take nothing from the note.
- **No line is marked seen by it.** A page that differs doesn't prove what a line says of it, so the agent's lines stay the agent's word, logic and visual.

**Keeping it safe.** The garden's browser only looks elsewhere. Here it clicks, in the copies alone, as the owner agreed on 26 December:

- It opens only localhost. Any request that may save is stopped, to any host, and so is a step that leaves the app. From the first step on, what a page sends over a socket is dropped, since some backends save that way.
- It plays as a visitor or with the demo login, never with the person's saved sign-in. A page that needs that has no replay.
- What is typed is never shown in words, though the picture of the page has it.
- What stays open: an app that saves on a plain GET. A copy has its own SQLite files, but a hosted database is the person's. The block asks the agent to end before a step that saves.

## Which change a note belongs to

The one that added its file: the commit, the prompt whose edits hold it, or the uncommitted row. This is how any changed file finds its change today. A squashed commit has every note it brought, and of the prompts that made one commit, the last has the notes no turn of theirs is known to have written. A commit that brings only a note has no row. A note is not itself listed as a changed file, and is not part of what makes a page look changed.

## What is kept of it

Each line is checked before it is shown:

1. The file is one the change touched.
2. The code is in the lines the change added or removed, spaces aside.
3. The page is one the app has, in either version. One given without the language that stands in front of it (`/app` for `/:locale/app`) counts. If not, the line stays and names no page.

A file is given from the app's folder, `../` included, or from the repository's top.

A line that fails 1 or 2 is dropped, and counted in the log of before and after. Beside the rules' lines:

- Where a rule gave both values and the agent's line has them too, the rule's stands and the agent's is left out.
- Where a rule says only that a part changed, the agent's line on that part stands in its place.
- Where both say something of the same code, both are shown and count as one.

A visual line isn't counted: what a card counts as visual is what a browser saw. A note is text from a file: sizes are capped, it is shown as plain text, and its code goes through the dots that hide keys (`src/change-secrets.mjs`).

These checks stop a line about code that isn't there. They don't stop a wrong account of code that is, which is why a line always says whose it is.

## Turning it off

`"changes": "deterministic"` in `settings` (`.vibegarden/tests.json`). The garden then ignores notes, and the next `init` takes its block out of the agent's files. The default is `"agent"`. Vibegarden still never writes in `.vibegarden/`: the person sets this, or their agent when asked.

## What it changes elsewhere

- `AGENTS.md` rules: `init` may write the marked block; the garden reads `.vibegarden/changes/` too. With the replay, its browser clicks, in the copies alone.
- "No model involved", in the README, the skill and the guide: true of the tree and the rules. The notes are the person's own agent's. The garden itself still calls no model and sends nothing anywhere.
- `init` takes out 0.5.0's block, so the new one has marks of its own.
- New words go in [Words people see](../words.md) before they are shown.

## Tried

It is the default from the start, as the owner decided. On 26 December, Claude Code alone, `claude -p` with Haiku or Sonnet, in fresh copies of a two-page React app set up by `init`, told only what to change and nothing of notes:

- Seven tasks that change what the app does: a note each. One rename: none.
- 16 lines, all kept. Each was right against its diff, as read by the one who built this, not by a blind reader.
- The rules alone, on the same seven: one said in full, two in part, four not at all.

Eight more sessions, in an app that already held a note to copy, went the same way: six changes with a note each, a rename and a question with none.

With the steps in the block, four more on the same day, told nothing of steps: a dialog behind a button (Haiku and Sonnet) and an error shown on a press (Sonnet) each came with the steps to it, a reworded heading (Haiku) with none. Two of the three were opened in a garden, the dialog and the error by Sonnet: both played, and the error, which no page shows as it opens, stood before and after with its outline.

On 27 December, 42 sessions of Claude Code in 13 public apps, judged by readers who weren't told whose the lines were ([run](../runs/2026-12-27-change-notes-on-real-apps.md)): 34 of 36 changes got a note and none of 6 refactors did. Of the notes' 90 lines 96% were right and 4% wrong. A right line stood for 70% of the logic that matters, against 6% by the rules alone on the same changes.

In conversations of twelve requests, the same day ([run](../runs/2026-12-27-change-notes-in-long-sessions.md)): 52 of 52 changes had a note, the last ones as the first, and none of 9 refactors and comments did. Of 101 lines 87% were right and 5% wrong, no worse late than early.

On 28 December the block asked the agent to read its change again first ([run](../runs/2026-12-28-change-notes-reread.md)). On 14 tasks not used before, a right line stood for 83% of the logic that matters, against 70% with the block as it was, for 14% more time over all tasks. It finds side effects, and next to none of the bugs a change brings in.

Not tried: Lovable, Bolt, Replit, Cursor, Codex; a session long enough for its start to be summarized; an app builder's preview.

## Left out

- Replaying the agent's own session (its messages and tool calls), and recording what people do in the app.
- Asking a model to read changes that have no note.
- Notes for changes made before this.
