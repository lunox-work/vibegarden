# Change lines: one line for what changed and for what was asked

Status: draft, 26 December 2026. Not built. The words and the order of work are agreed; whether restated requests may be committed with the app is open ([To decide](#to-decide)), and has to be settled before part B of step 2 is built. That part builds on [change notes](https://github.com/lunox-work/vibegarden/blob/vg1/docs/specs/2026-12-26-change-notes-design.md), which are on the branch `vg1` and not in `main` yet.

## Why

People read what changed in Changes in place of code: what a page shows, and what the app does. What they ask for next is written another way, as a prompt, and nothing sets the two side by side. The same kind of line should do for both: what changed, and what is wanted.

Two steps, in this order:

1. A logic line says **for whom or when** it holds, where the code settles it.
2. What was asked is set beside what was found.

## What the engine can fill in today

The first idea was `Where · who or when · before → after · how we know`. Held against what the garden says now:

- **Few logic lines have a before and an after.** Of 1,360 different lines the engine gave while it was worked on, pooled from the logs of several of its versions:

  | What the line says | Share |
  |---|---|
  | What it can do now, or no longer: “can now send to /api/notes” | 49% |
  | Only that a part changed | 18% |
  | One value and then another: “Max upload size: 10 MB → 100 MB” | 13% |
  | New, or removed | 14% |
  | Something else | 6% |

  A rough count by the words of the lines, on public apps, with no weight for how often each came up. It is good enough to say that `→` can't be a part every line has.
- **The thing itself has no place in it.** “Upload · when a file is over the limit · 10 → 100 MB” doesn't say which limit, and “when a file is over the limit” is what a limit is, not when this one holds. Today's “Max upload size” says it.
- **Sometimes who or when is what changed.** ““Delete” shown to: everyone → admin”. There it is the value, and a second one beside it would say it twice.
- **For a visual line, who and when are known already.** The browser opened the page as a user the garden names, as it loads, 1280 px wide. What shows only on a phone or after a click isn't compared at all.
- **How we know is said by the heading.** What a browser saw stands with the pages; what was read from the code stands under **Logic changes**, behind the scenes. The same words at the end of every line would be read once and then skipped.

## The line

> **thing**, for whom or when: **what is different**

with the page as its heading or its button, as now.

| | Line |
|---|---|
| Visual, found | Title larger, 18 → 24 px |
| Visual, asked | Title larger, to 28 px |
| Logic, found | Max upload size: 10 MB → 100 MB |
| Logic, found, for some | Max upload size, for people on Free: 100 MB → 20 MB |
| Logic, found, with no values | Editor, on pressing “Save”: can now send to /api/notes |
| Logic, asked | Max upload size, for people on Free: 20 MB |
| Asked to stay | Max upload size, for people on Pro: stays |

What is different takes one of five forms: **was → is**, **new**, **removed**, **can now / no longer**, and, only for what was asked, **stays**. “Changed” alone is what a line says when none of these is known, and is never something asked for.

In the data, a line is what it is today with these beside it. Nothing the engine says now is written again:

```js
{
  side: "logic",            // or "visual"
  from: "code",             // "browser", "migration", "agent" or "asked"
  pages: ["/upload"],
  name: "Max upload size",
  who: "people on Free",    // absent: not settled. null: read, and it holds for everyone
  when: null,               // the same: absent, null, or “pressing “Save””
  before: "100 MB", after: "20 MB",
}
```

`from` is on every line and never lost on the way to the screen. It is what keeps **Evidence stays honest**: seen in the browser, read from the code (a migration is code too), said by the agent and asked for are four things, and no line is two of them.

## Step 1: for whom, or when

The code is read as now, with no model.

**Said where it is spelled out round the changed value itself:**

- a role, a plan or being signed in: `plan === "free" ? 20 : 100`, a table with a row for each plan, an `if` round it, or an early `return` before it in the same function;
- what sets it off: pressing a named button, sending a named form, opening the page. `src/change-clicks.mjs` follows these already;
- one method of an address, or a schedule, where the line doesn't have it in its name.

**The words** are those Changes has: “people who pay”, “signed-in people”, “admin”, “until email confirmed”. At most one who and one when. With more than that, or one condition that can't be read, the line says neither.

**Held back, as every other claim is:**

- It must be the same in both versions. A condition that changed is a change with a line of its own.
- A condition that isn't settled is never “everyone”. The line is what it is today, and only the data tells *not settled* from *holds for everyone*, which step 2 needs.
- A check in the code that calls it is left out, unless there is only one such caller. The line would be true of one way in and not of the others.

**Ready when,** on commits of apps not used before, read by judges who write down what changed first and don't know which engine is which:

- at least 19 in 20 of the conditions said are right;
- no more lines are wrong than without them (15% on the last such set);
- the time for a commit stays within a tenth of today's 63 ms.

The clones, lists and verdicts of the ten sets were kept in an ignored folder of a worktree that has since been removed. The new set has to be picked and judged from nothing.

## Step 2: asked, beside found

### What it may claim

On the last set of new apps 62% of the logic lines were right, 15% were wrong, and 54% of the changes that matter had no line ([run](../runs/2026-12-26-logic-changes-on-real-commits.md)). So:

- **Something found is evidence. Nothing found is not.** With no line for what was asked, the likelier reason is that the engine missed it. No words may read as “not done”.
- **The strongest thing it can say is that something is otherwise than asked**: 25 MB where 20 was asked for, or another value where it was to stay. That needs only a line that is there.
- **It is not a review of the code.** There is no score, no “4 of 5 done”, and nothing turns green for a whole change.

### Two ways to know what was asked

**A. From the garden, with no agent.** An edit pinned with **Edit page** already has its page, its part and the person's own words (“Pricing, Title: make it 28 px”), and Changes has them with the change they led to. What was found on that part of that page can stand under them. The words aren't read for a value: they are shown as typed, beside what the browser saw. This needs each pin kept with its prompt; today only their text is, for a week. It works for what was sent from the garden to Claude Code.

**B. From the agent, in its change note.** The person types as they do now. The agent puts the request in lines. Where it writes them is **not decided** ([To decide](#to-decide)). Shown here is one of the ways, the same file `vg1` has it write for what it changed, which is committed with the app:

```json
{
  "version": 1,
  "asked": [
    { "id": 1, "kind": "logic", "page": "/upload", "thing": "Max upload size", "who": "people on Free", "after": "20 MB" },
    { "id": 2, "kind": "logic", "page": "/upload", "thing": "Max upload size", "who": "people on Pro", "stays": true },
    { "id": 3, "kind": "visual", "page": "/upload", "thing": "Title", "how": "larger" }
  ],
  "lines": [
    { "for": 1, "kind": "logic", "page": "/upload", "says": "Files over 20 MB are refused on Free, was 100 MB", "file": "src/limits.ts", "code": "free: 20" }
  ]
}
```

- `asked` is written before the work and `lines` after it. The garden can't tell whether that order was kept, and doesn't say it was.
- In the note, a garden that doesn't know `asked` reads the rest as it does now.
- **Only what the person asked for.** For “make the title bigger” the line is “larger”. “28 px” is the agent's own choice and belongs in `lines`. Where the garden has the prompt (Claude Code), it checks: a number or quoted words that aren't in the prompt are taken off the line. No quote of the prompt is put in the file, but the lines are still a close restatement of it.
- The lines stand under the person's own words, as **As your agent understood it**. They never take their place.

**An agent that sends no `asked`:** the card is what it is today, the person's words and what was found. Nothing says that lines are missing.

### How the two are matched

The names won't agree: the agent writes “Max upload size” where the engine reads “Upload limit”. So names of logic aren't compared. The agent points, and the garden looks for itself:

1. An asked line leads to the agent's line for it (`for`), and that to a file and a piece of code, which `vg1` checks is in the change.
2. The engine's own line on that same code is taken, if it has one.
3. The two are held together by value, or by direction (“larger”) where no value was asked for.

A visual line is matched by its page and part, against what the browser saw on that page.

**The agent's own note never confirms a request.** Both would be the agent's word. It is shown, as the agent's.

### What each line then says

| What the garden has | Said beside the asked line |
|---|---|
| The browser saw it on that part | **Seen on the page**, and the found line |
| The code has that value at that place | **In the code**, and the found line |
| The same thing, with another value | **Now 25 MB, not 20 MB** |
| It was to stay, and a line says it changed | **Asked to stay. Now 25 MB** |
| Only the agent's line | **Your agent says so**, and its line |
| The page was compared and is alike | **This page looks the same** |
| Nothing | **Couldn't be checked**, with why where it is known (“its page didn't open”, “only on a phone”) |

What was found and belongs to no asked line stands under **Also changed**, looking as it does now. It isn't “not asked for”: most prompts are shorter than what they take, and a new table for a new feature is no surprise to warn of. With no asked lines there is no such heading.

This replaces the first idea of *asked and done*, *asked, but not found* and *changed, but not asked for*. The first is more than a line of code shows, and the other two read as faults of the agent where they are mostly gaps in what the garden sees.

All of it is in the change's card and over its pages, where the lines are now. There is no new button, step or setting: `"changes": "deterministic"`, which `vg1` adds, turns B off with the notes. The new words go in [Words people see](../words.md) before they are shown.

### The rule about the hook

`AGENTS.md` says the waiting hook tells the agent “only what the person sent from the garden, when they sent it”. **That rule stays as it is.** The hook could ask for the lines with each prompt, but it would then speak for Vibegarden, and only in Claude Code, and only for prompts sent from the garden.

The asking is in the marked note `init` leaves in the agent's instructions, which `vg1` adds. It can be seen there, is under version control, and reaches any agent that reads it. What would change:

- **The marked note:** a few lines more, on `asked` and on where to write it, once that is decided.
- **“Evidence stays honest” in `AGENTS.md`:** one sentence more. *What was asked is never drawn as found, only a line from the browser or the code confirms it, and nothing found never reads as not done.*
- **The hooks, the inbox and what the agent is told with a prompt:** nothing.

### Ready when

On prompts given to agents in real apps, judged by readers who aren't told what the garden said:

- at most 1 in 50 of **Seen on the page** and **In the code** is wrong;
- at most 1 in 20 of **Now …, not …** and **Asked to stay** is wrong;
- the agent's `asked` lines leave out or change what was meant in at most 1 in 10 prompts;
- the share of **Couldn't be checked** is reported. If it is most of them, B isn't worth its room on the card.

These limits are a first proposal. Nothing of this has been measured.

## Order of work

1. Step 1. It needs nothing from other branches, though `vg1` also changes `src/change-code.mjs` and `src/change-backend.mjs`, so it starts from `main` once that is merged.
2. Step 2, A.
3. `vg1`'s notes, merged and judged on real apps as its own spec says is still to do.
4. Step 2, B, only if those notes hold up, and once it is decided where requests are kept: it rests on agents writing the notes, and on their pointing at the right code.

`vg1-replay` lets a note carry the clicks that lead to a change. Where a replay shows a difference, it is something a browser saw, and counts as that here. `vg3` has no changes of its own yet.

## What is borrowed

| From | Taken | Left |
|---|---|---|
| [OpenSpec](https://github.com/Fission-AI/OpenSpec/blob/main/docs/concepts.md) | Added, modified and removed as the forms of a change | Merging them into a record of how the app works (below) |
| [EARS](https://alistairmavin.com/ears/) | *While* a state and *when* a trigger are two things: who, and when | “The system shall”, and any number of states: a line has one |
| [Kiro's bugfix specs](https://kiro.dev/docs/specs/bugfix-specs/) | Saying what must stay (“SHALL CONTINUE TO”), as **stays** | The document for each fix |
| [Specification by example](https://en.wikipedia.org/wiki/Specification_by_example) | Nothing yet. For a limit, a case between the two values would explain it: “a 50 MB file was let in, and is now refused” | Examples as tests: **Behaviour** does that for apps that set it up |
| [Agentation's schema](https://www.agentation.com/schema) | Nothing: a pinned edit already has its page, part, file and line | Its format, which has no field for a value before or after |

## Left out

- **A record of how the app works now, built up from the lines.** With more than half of what matters missing, it would leave out most rules and look whole. What isn't in it would be read as not there.
- **Asking a model** to read the prompt, or to match the lines.
- **Holding the agent to it.** Nothing is refused and nobody is sent back.
- **Following a request over several changes.** One that is asked in one prompt and done in the next is, in the first, a line that couldn't be checked.

## Known limits

- The agent may misread the request. The check on numbers and quoted words finds what it added, not what it misunderstood. The person's own words above the lines are what shows that.
- In an app builder the garden has no prompt to check against.
- If `asked` goes in the committed note, anyone with the repository can read what was asked for, done or not. That is the open question below.
- A note is found with the code it came with, so lines kept in it show from the first saved edit, not before the work starts.

## Decided

26 December 2026:

- **The words** are “Couldn't be checked” and “Also changed”, in place of “asked, but not found” and “not asked for”.
- **B comes after A**, and after `vg1`'s notes are judged on real apps.

## To decide

**May restated requests be committed with the app?** Open, to be settled before B is built.

[The guide](../guide/changes.md) and the README say “Prompts never leave your computer”. An `asked` line is no quote, but it is a close restatement of a prompt, and once committed anyone with the repository can read it, also where the work was never done.

- **In the committed note.** Works for any agent, app builders among them. The promise would no longer hold as people read it, and both places would have to say what is kept and where.
- **In a file git ignores.** The promise holds. In an app builder, where the garden and the agent share no computer of the person's, it may not reach the garden, and a change opened from another clone has no `asked` lines. An ignored file isn't found with the change it came with, as a note is, so tying it to its change needs a way of its own.

Whichever it is, `lines` in `vg1`'s notes say what the code does now, not what was asked for, and are not part of this question.
