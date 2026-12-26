# What a before and after says, judged (2026-12-26)

The lines over a before and after are worked out by rules, with no model. Here a model was the judge while the rules were being improved: it looked at the two pictures of a change, then at the engine's lines, and counted what was missed, wrong, needless or unclear. The engine itself is still rules alone, on the person's computer, with no key.

## How

- **Changes of eight public apps**, cloned outside this repository, opened as a garden opens them (`node scripts/judge.mjs take`, see [Tests](../development.md#tests)). 33 pairs are the apps' own commits. The other 81 are edits another agent made in a copy, each with a list of what it had changed, so what is missed can be counted too.
- **Six small rounds.** After each, all earlier pairs were compared again and every line that came or went was looked at. Each fix has a test on a made-up page, and none names an app.
- **Three apps were kept aside.** Each was judged before any fix had seen it, blind: the lines of the engine on `main` (581affe) and of the new one side by side, in an order the judge wasn't told. Once judged, an app's faults were fixed like the others', so each could be used so once.

| Kept for fixing | Stack | Pairs |
|---|---|---|
| [shadcn-landing-page](https://github.com/leoMirandaa/shadcn-landing-page) | Vite, React | 6 commits, 24 edits |
| [shadcn-admin](https://github.com/satnaing/shadcn-admin) | Vite, React | 14 commits, 14 edits |
| [free-react-tailwind-admin-dashboard](https://github.com/TailAdmin/free-react-tailwind-admin-dashboard) | Vite, React | 12 commits |
| [free-nextjs-admin-dashboard](https://github.com/TailAdmin/free-nextjs-admin-dashboard) | Next.js | 8 edits |
| [nellavio](https://github.com/nellavio/nellavio) | Next.js | 1 commit, 8 edits |

## Faults on apps no fix had seen

Nine edits each. The two engines were given the same pages.

| App, and the round before it was judged | On `main` | New | Missed | Wrong | Needless | Unclear |
|---|---|---|---|---|---|---|
| [flowbite-react-admin-dashboard](https://github.com/themesberg/flowbite-react-admin-dashboard) (Vite, React), after 3 | 26 | 24 | 4 → 3 | 7 → 6 | 12 → 12 | 3 → 3 |
| [open-react-template](https://github.com/cruip/open-react-template) (Next.js), during 4 | 7 | 8 | 1 → 1 | 1 → 1 | 4 → 4 | 1 → 2 |
| [sneat](https://github.com/themeselection/sneat-vuetify-vuejs-admin-template-free) (Vite, Vue, Vuetify), after 5 | 30 | 19 | 3 → 5 | 7 → 5 | 14 → 6 | 6 → 3 |

- **The first two are ties.** Rounds 1 to 3 had learnt the apps they were fixed on, and helped little elsewhere. From there on the faults of an app kept aside were what was fixed.
- **The third is the measure of this work:** about a third fewer faults, on a framework and a set of components no other app here had. It missed two things more than `main`: a table rebuilt from a list was said as "Redesigned" alone, without its new title and sample words.
- **Round 6, on what the third app showed, has no unseen app after it.** Nine pairs are few, and another judge would count a little differently.
- No earlier pair got worse in any round, by reading every line that changed.

## What was wrong, and is fixed

- **A page was frozen before its own code was in.** Two of the Vue app's nine changes had an empty "before", so the whole page was said to be new. A page that loads its route when it is opened shows its frame first, and what shows was taken for all of it. The app's own scripts are waited for now, 20 s at most. Compared again, both say each thing that was changed.
- **A Next.js 15 app whose dev script says `--turbopack` had no before and after:** none of nine changes opened, and all do now. The copy's dev script drops the flag; the app's own is not touched.
- **Tables were read cell by cell.** A column that came or went was a line for each row, and cells were taken for their neighbours'. Columns are matched by their headings, whatever their capitals.
- **Fields drawn by their frame weren't seen.** Vuetify and Material UI lay a see-through `<input>` under a label, so a new field was "4 boxes added". It is a field, by its label, and "Fields now 3 in a row, was 2" is said of a form laid out otherwise.
- **An icon cut out by a mask was a coloured box.** Another icon there went unsaid. It is a picture now.
- **What follows from a change was listed as one:** what scrolled out of a list, what the page's own height moved, a switch's knob, a glow behind the page, the frame of a field.
- **Some lines said too little.** "Restyled" says what is seen first. "Box added", four times, is "Box “New orders” and 3 more added". Buttons say that they went to the other side of their form or fill it, and an icon that it went from above its title to beside it.

## Still open

- **An app that isn't Vite or Next has no before and after.** [astro-paper](https://github.com/satnaing/astro-paper) was to be a fourth app kept aside, and none of its pages could be opened.
- **A file an app writes as it is installed is missing from its old versions** ([known issue](../known-issues.md#history-of-changes)). The Vue app does this; its file was put into its copy's history to compare it at all.
- **A list rebuilt as a table** is "Redesigned" and says nothing of the words that changed with it.
- **Four icons to press** are "4 buttons removed": an icon with no name has nothing to be called by.
- **A glow drawn by an element inside a button** can be "Drawn otherwise, 200 × 80 px" when the button moves with the page's foot.
