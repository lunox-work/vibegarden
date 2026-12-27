# The logic lines that are wrong, and what mending them gives

27 December 2026. [Spec](../specs/2026-12-23-backend-changes-design.md). How it is done: [development](../development.md#tests).

## What was tried

24 open-source web apps that no earlier set used, 12 to learn from and 12 kept aside. On the first 12, three readers (agents) held each line the engine says of 120 commits against the code of both versions. What was wrong was put down to its cause, and mended where any app could meet it. Then the engine before and after was run on the 12 kept aside, and on 2,593 commits of the earlier sets.

## What the readers found

| Commits | Lines | Right | Vague | Noise | Wrong |
|---|---|---|---|---|---|
| 120 | 143 | 85 (59%) | 32 (22%) | 11 (8%) | 15 (10%) |

## What was mended

- **“Anyone can call it”, of two procedures only admins can use.** The router calls them public, and each asks who is there in its own code. It is said now only where the procedure's own code asks nobody and hands nothing on that could.
- **A procedure renamed was called new.** It is held against the one that went where most of both is the same and it saves the same.
- **Words caught where they are thrown** were said to stop somebody. They aren't where the `catch` does nothing with the error but log it.
- **The shape an AI model answers in** was read as a form's fields.
- **A model asked through Anthropic's package** wasn't known as one, so a call written otherwise was said to be new.
- **The same address asked with POST in place of GET**, and a value now read from the body and before from the address, were called new.
- **A button that says “Working…” while it works** was said to be gone, in Svelte and Vue.
- **A delete that asks on the page now**, not in the browser's own box, was said to be able to delete no longer. This was seen in an earlier run, not in this one.

## What it gives

| | Lines | Differ | |
|---|---|---|---|
| The 12 learned from | 143 → 139 | 10 gone, 6 in their place | All 10 were wrong. No right or vague line went |
| The 12 kept aside | 159 → 159 | none | |
| Earlier sets, 2,593 commits | 3,340 → 3,339 | 9 gone, 8 in their place | Looked at by hand, not by readers |

- **On apps it wasn't mended on, it gives nothing that can be measured.** Not one of 159 lines is another. The causes are real and the mending is right, but each is rare: a new app has others.
- So the share of wrong lines on a new app is still about one in ten. The lines of the 12 kept aside were not judged: with no line different, readers could say nothing of old against new.
- **The apps kept aside did find a fault in the mending.** The first version said that buttons which had become icons were gone and new. Two older gaps were behind it, mended too: what a button in Svelte or Vue does wasn't read where it is written as an arrow, and a label that is worked out was taken as its words. Two of those commits have been looked at for it, so they are no longer unseen.
- **It costs about 4% more time:** 120 commits read in 30.1 s before and 31.3 s after, all added up, the mean of two runs in turn.
- The earlier sets and the timing were run before that last edit, which touches only Svelte, Vue and Astro files. The nine commits of the earlier sets that touch one were run again after it, and say the same.

## Wrong still

Five of the 15: a check before pages in a folder where Next doesn't look for it, tables called new for a script that only reads them, two of one commit whose own code can't work, and a relation's rule on a database that keeps none. Each was met in one app.
