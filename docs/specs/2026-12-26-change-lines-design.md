# Change lines: one line for what changed and for what was asked

Status: 27 December 2026: step 1 is built (`src/change-round.mjs`). It is right and seldom speaks ([how it did](#how-it-did)). Step 2 is built too: A (`src/change-asked.mjs`, [as built](#a-as-built)) and B (`src/change-understood.mjs`, [as built](#b-as-built)). B rests on [change notes](2026-12-26-change-notes-design.md), which are in `main` and were [judged on real apps](../runs/2026-12-27-change-notes-on-real-apps.md).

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
- **For a visual line, who and when are known already.** The browser opened the page as a user the garden names, as it loads, 1280 px wide. What shows only on a phone isn't compared at all, and what shows only after a click only where the agent's note carries [the steps](2026-12-26-change-notes-design.md#the-replay-where-a-change-needs-one).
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
  kind: "limit",
  pages: ["/upload"],
  name: "Max upload size, for people on Free", // as it is read
  thing: "Max upload size",                    // without who and when; absent where neither is said
  who: "people on Free",                       // absent: not settled
  when: "pressing “Save”",                     // the same
  before: "100 MB", after: "20 MB",
}
```

**How we know is `kind`,** which every line has had all along and never loses: a rule or `backend` is read from the code, `sql` from a migration, `agent` is the agent's word, and what a browser saw is kept apart from all of them. It is what keeps **Evidence stays honest**. The draft had a second field for it, `from`, and one for the side, `side`. Both would have said again what `kind` says. What was asked for gets a `kind` of its own with step 2.

Nothing says “holds for everyone”. The draft had `null` for it. A check may stand in the code that calls this one, so one function never settles it, and a line that isn't settled is only that.

## Step 1: for whom, or when

The code is read as now, with no model.

**Said where it is spelled out round the changed value itself:**

- a role, a plan, paying or being signed in: each side of `plan === "free" ? 20 : 100`, a table with a row for each plan, an `if` or `&&` round it, or an early `return` before it in the same function;
- the same by a guard's name, which is how most apps do it: `await requireAuthAndRole(["ADMIN"])`, `protectedProcedure.mutation(…)`, `app.post("/notes", requireAuth, …)`. A guard that is given something that can't be read says nothing;
- what sets it off: pressing a named button or sending a named form, where nothing else on the part does the same, and one method of an address for a limit in its code.

It is said of limits, fields, links and messages, and of what the server's own code can newly do, where every place that does it is asked the same before. What a press leads to was said already (“Editor: changed, “Save” can now …”) and is now in the line's own form (“Editor, on pressing “Save”: can now …”).

**The words** are those Changes has: “people who pay”, “signed-in people”, “admins”. At most one who and one when. With more than that, or one condition that can't be read, the line says neither. Two are one where the first holds of the second anyway: an admin is signed in.

**Held back, as every other claim is:**

- It must be the same in both versions. A condition that changed is a change with a line of its own. Of a limit that is new, or gone, it is that version's.
- A condition that isn't settled is never “everyone”. The line is what it is today.
- **Who is asked about must be whoever is using the app:** never one of a list, one looked up by an address or an email, one a form picks, or the person a card is about.
- A check in the code that calls it is left out. The draft would have said it where there is only one such caller; that isn't built.

**Ready when,** on commits of apps not used before, read by judges who write down what changed first and don't know which engine is which:

- at least 19 in 20 of the conditions said are right;
- no more lines are wrong than without them (15% on the last such set);
- the time for a commit stays within a tenth of today's 63 ms.

### How it did

[Held against real commits](../runs/2026-12-27-who-and-when-on-real-commits.md) on 27 December 2026: 40 of 40 conditions right with the engine as it is now, only 7 of them in apps it had never met; the same lines as without them; no time that can be measured. **It speaks seldom, of about one line in forty**, mostly “signed-in people” and a button's name. A role or a plan beside the changed value is rare in real apps. So asked lines that name people (step 2B) will seldom find one in the code to be held against.

## Step 2: asked, beside found

### What it may claim

On the last set of new apps 62% of the logic lines were right, 15% were wrong, and 54% of the changes that matter had no line ([run](../runs/2026-12-26-logic-changes-on-real-commits.md)). So:

- **Something found is evidence. Nothing found is not.** With no line for what was asked, the likelier reason is that the engine missed it. No words may read as “not done”.
- **The strongest thing it can say is that something is otherwise than asked**: 25 MB where 20 was asked for, or another value where it was to stay. That needs only a line that is there.
- **It is not a review of the code.** There is no score, no “4 of 5 done”, and nothing turns green for a whole change.

### Two ways to know what was asked

**A. From the garden, with no agent.** An edit pinned with **Edit page** already has its page, its part and the person's own words (“Pricing, Title: make it 28 px”), and Changes has them with the change they led to. What was found on that part of that page can stand under them. The words aren't read for a value: they are shown as typed, beside what the browser saw. This needs each pin kept with its prompt; today only their text is, for a week. It works for what was sent from the garden to Claude Code.

#### A, as built

- Each edit is kept with its prompt: its page, its part and its words (`pinned`, in the inbox's record as it is sent, then in the archived prompt for good). The agent is told nothing more than before.
- On each version the part is found by its words, and by its place only where that was measured at the width versions are opened at. Two that could be it are none, and so is one of quite another size. [On real pages](../runs/2026-12-27-pinned-parts-on-real-pages.md) 1 in 200 found was another part.
- A line stands under the edit whose part it is on or in, never under one it only surrounds, and under one edit alone: the one on the smallest part.
- Over the page: the words, **Seen on the page** with those lines, then **Also changed** with the rest. Nothing on that part: the words alone. A page that looks the same has no pictures, so its edits stand over the lines of what changed behind it.
- Left out: a rule from the code under the words. It stands with the page's other logic, and no browser saw it on that part.
- [Two edits really sent](../runs/2026-12-27-asked-lines-on-real-changes.md#one-whole-run) to an agent came out right. Not measured yet: many of them, judged by readers.

**B. From the agent, in its change note.** The person types as they do now. The agent puts the request in lines. It writes them in a file git ignores ([Decided](#decided)), beside the note it writes of what it changed. What the two hold, shown as one:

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

#### B, as built

Where this differs from the plan around it, this is what holds.

- **Two files of one name.** Before the work the agent writes `.vibegarden/asked/<name>.json`, after it the note `.vibegarden/changes/<name>.json`. The name ties them, and `for` in a line of the note leads to a request in the other. The note is found with its change as before; the requests are read from the folder the garden runs in, not from git.
- **Kept out of git** by the line `asked/` in `.vibegarden/.gitignore`, which `init` writes where git doesn't ignore the folder yet. The line stays when the notes are turned off, since files may still be there.
- **In the code** has a second way to be known. The engine seldom has a line of its own on the very code the agent points at. So the value or the words asked for may also stand in the code the agent copied, where the change added them and what they replaced hadn't them. That code is then shown as it is.
- **Everything asked for in a line must be found.** “New, with a gear icon” isn't seen because something new is there.
- **What the garden can't tell, it leaves at the agent's word.** Among these: a look that was to stay and may have changed, and a line that asks for more than one thing where the code shows one.
- **On the open card** a request names its page and has one line under it. What was found for it is with the pages.

### How the two are matched

The names won't agree: the agent writes “Max upload size” where the engine reads “Upload limit”. So names of logic aren't compared. The agent points, and the garden looks for itself:

1. An asked line leads to the agent's line for it (`for`), and that to a file and a piece of code, which the garden checks is in the change.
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

All of it is in the change's card and over its pages, where the lines are now. There is no new button, step or setting: `"changes": "deterministic"`, turns B off with the notes. The new words go in [Words people see](../words.md) before they are shown.

### The rule about the hook

`AGENTS.md` says the waiting hook tells the agent “only what the person sent from the garden, when they sent it”. **That rule stays as it is.** The hook could ask for the lines with each prompt, but it would then speak for Vibegarden, and only in Claude Code, and only for prompts sent from the garden.

The asking is in the marked note `init` leaves in the agent's instructions, which is there already. It can be seen there, is under version control, and reaches any agent that reads it. What would change:

- **The marked note:** a few lines more, on `asked` and on where to write it, that git ignores.
- **“Evidence stays honest” in `AGENTS.md`:** one sentence more. *What was asked is never drawn as found, only a line from the browser or the code confirms it, and nothing found never reads as not done.*
- **The hooks, the inbox and what the agent is told with a prompt:** nothing.

### Ready when

On prompts given to agents in real apps, judged by readers who aren't told what the garden said:

- at most 1 in 50 of **Seen on the page** and **In the code** is wrong;
- at most 1 in 20 of **Now …, not …** and **Asked to stay** is wrong;
- the agent's `asked` lines leave out or change what was meant in at most 1 in 10 prompts;
- the share of **Couldn't be checked** is reported. If it is most of them, B isn't worth its room on the card.

These limits were a first proposal. [Held against real changes](../runs/2026-12-27-asked-lines-on-real-changes.md) on 27 December 2026:

- **In the code:** 10 of 10 right, too few to show 1 in 50. **Seen on the page:** 1 wrong of 43 on pages it hadn't met, just over the limit, and mended since.
- **Now …, not …:** none of 15 wrong. **Asked to stay** never came up.
- **The agent's lines** leave out or change something in 1 of 34 prompts.
- **Couldn't be checked** is 7% by the code alone, but **Your agent says so** is 88%. With the pages opened it will be less, by how much isn't known: only [one change](../runs/2026-12-27-asked-lines-on-real-changes.md#one-whole-run) was followed from prompt to pages.

## Order of work

1. Step 1. Built.
2. Step 2, A. Built.
3. The notes, merged and judged on real apps. Done.
4. Step 2, B. Built. It rests on agents writing the notes, and on their pointing at the right code.

A note may carry the clicks that lead to a change. Where a replay shows a difference, it is something a browser saw, and counts as that here.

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
- Requests stay in the folder they were written in. In another clone, another worktree and most app builders a change has none.
- Only the prompt a change came with is checked. After “yes, do that”, a value from an earlier prompt is taken off its line.
- If `asked` goes in the committed note, anyone with the repository can read what was asked for, done or not. That is why it doesn't ([Decided](#decided)).
- A note is found with the code it came with, so lines kept in it show from the first saved edit, not before the work starts.

## Decided

26 December 2026:

- **The words** are “Couldn't be checked” and “Also changed”, in place of “asked, but not found” and “not asked for”.
- **B comes after A**, and after the notes are judged on real apps.

27 December 2026:

- **Restated requests are not committed with the app.** They go in a file git ignores. [The guide](../guide/changes.md) and the README say “Prompts never leave your computer”, and an `asked` line, though no quote, is a close restatement of a prompt. In an app builder, where the garden and the agent share no computer of the person's, it may not reach the garden, and a change opened from another clone has no `asked` lines.
- **A request is tied to its change by its file's name,** the same as the note's.
