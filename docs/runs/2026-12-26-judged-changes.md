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

## Later the same day: more kinds of apps, and faster

Five more rounds, on apps of other kinds. The engine on `main` is still the one of 581affe.

| App | Stack | Pairs |
|---|---|---|
| [material-kit-react](https://github.com/minimal-ui-kit/material-kit-react) | Vite, React, Material UI | 8 |
| [tailwind-nextjs-starter-blog](https://github.com/timlrx/tailwind-nextjs-starter-blog) | Next.js, contentlayer | 5 |
| [flowbite-svelte-admin-dashboard](https://github.com/themesberg/flowbite-svelte-admin-dashboard) | SvelteKit | 8 |
| [astro-paper](https://github.com/satnaing/astro-paper) | Astro | 4 |
| [portfolio](https://github.com/dillionverma/portfolio) | Next.js, Motion | 5 |
| [vuestic-admin](https://github.com/epicmaxco/vuestic-admin) | Vite, Vue, Vuestic | 9 |
| [antd-multipurpose-dashboard](https://github.com/design-sparx/antd-multipurpose-dashboard) | Vite, React, Ant Design | 6 |

### Judged before any fix had seen them

| App | On `main` | New | Missed | Wrong | Needless | Unclear |
|---|---|---|---|---|---|---|
| Svelte, before its pages ran their own code | 20 | 19 | 0 → 0 | 5 → 8 | 12 → 11 | 3 → 0 |
| Material UI | 20 | 16 | 4 → 2 | 4 → 3 | 6 → 4 | 6 → 7 |
| Blog | 10 | 10 | 1 → 1 | 1 → 1 | 8 → 8 | 0 → 0 |
| Vuestic, after two rounds on those | 12 | 9 | 0 → 0 | 6 → 0 | 3 → 3 | 3 → 6 |
| Ant Design, after three rounds on those | 10 | 8 | 1 → 1 | 5 → 4 | 2 → 0 | 2 → 3 |

Material UI, Vuestic and Ant Design got better before anything had been fixed for them, the last by little. The blog didn't, and Svelte's pages had more wrong lines than before. The numbers are small: read them as a direction. The faults found were then fixed like the others', so no app is unseen after the last round. Nine changes were made to the Ant Design app and six could be judged: two named a page with no address of its own, and one page was reached by no code the garden followed then.

### Judged after their lines had been looked at

These lines were read while the rules were written, though no judge's count was. They say what was fixed, not how it does elsewhere.

| App | On `main` | New |
|---|---|---|
| Svelte, once its pages ran their own code | 18 | 6 |
| Astro | 22 | 5 |
| Portfolio | 8 | 2 |

### What opens now

- **Material UI and the blog had no before and after at all.** One imports `src/…` by its `baseUrl`, so no change reached a page; the other's dev script begins with `cross-env`. All 13 changes open.
- **No SvelteKit page ran any of its own code in an old version.** Vite refused the files it asked for by address, with the packages linked from outside the app's folder. A page was its server's first answer, without styles its script brings.
- **Astro opens**, in about 5 s for a first page. It needs its packages inside its folder, and from an agent's shell Astro 7 goes to the background and leaves, which one option stops.
- **Pages that fade their words in** (Motion, AOS) could be frozen empty on one side. Words in the page's flow that can't be seen yet are waited for, up to 4 s, and scrolled to further down.

### Time

| | Before | Now |
|---|---|---|
| Three pairs of a Next.js app, one after another | 13.4, 10.4, 15.1 s | 12.1, 5.0, 6.0 s |
| Reading and comparing two pictures | 237 ms | 124 ms |

A Next app's old version is kept running and switched in place, as a Vite app's was. Held against copies started from nothing, no part of the six pages differed and the lines were the same. What is left is mostly the waits that make a picture the same each time, kept on purpose.

### What was wrong, and is fixed

- **Icons nobody named.** "Icon changed" says whose: a link's, a button's or a card's. An icon written as a word in a font that draws it ("account_circle", Material Symbols) was read as that word.
- **The same change, many times.** Ten dates written another way were ten lines, and three new links three.
- **What follows from a layout.** Boxes put one below another also said where each line of words broke, and that every picture was wider.
- **A shorter page.** What stood past its new end in a fixed sidebar was said to be gone.
- **Copies that didn't stand as the page did.** Every frozen page's parts were measured again and held against those of the live page, over some 350 pages. Fields of Ant Design forms stood beside each other in the copy and not one below another, and a last margin that reaches out of its box was lost (8 or 16 px on some pages). Both are right now. Left are a scrolled box, let out on purpose, and one page whose three columns the browser breaks differently from one load to the next.
- **Containers named by a figure** ("$24 K", "$ 9.99/per month"), and round corners said to have changed on a panel that only came first in its stack.
- **The wrong one of two.** Where two columns changed places, the one between them was said to have moved.

## Then: known changes, and four apps with no fix between

What a new app showed was mostly not a change missed but a line too many, or one that didn't say of what. A judge finds those a few at a time. So a change was made on purpose in frozen pages, one at a time, on 93 pages of the apps above (`scripts/known-changes.mjs`, see [Tests](../development.md#tests)): the engine should say that and nothing else.

| Known changes | Cases | Told, and nothing else: before | After |
|---|---|---|---|
| One at a time, a first pick | 573 | 474 | 536 |
| One at a time, a second pick | 576 | 477 | 532 |
| Two at once | 412 | 281 | 348 |
| One at a time, a third pick, words on every page | 665 | 566 | 619 |

Only the third pick was made after the rules were written, and it led to one more fix, worth 2 of its cases. The others shaped the rules. With two changes at once, a first version of the rules hid seven that had been told: other room over a thing, because something went elsewhere on the page. The rules were narrowed until none was.

What came of it, in every kind of app:

- **One thing in two lines.** A label and its list, words and their icon or their box, a person's row with no frame of its own: one line now, that names each part.
- **What only follows.** A page that got longer, words that wrap, "what is in it moved 22 px down", a small place drawn otherwise beside a real change.
- **"Now 3 in a row, was 4"** where one of the row had gone.
- **Icons said to have changed** when two things had changed places with their icons.
- **No name.** A box of icon buttons, an icon gone from each of 15 links, the line under a tab, a redesigned card that had also got another title.

### Judged with no fix between

Then the engine was left as it was (40218ef), and four apps that nothing here had seen were judged with it, blind as before: 32 edits, 111 things a person would see. No line was looked at until all four were judged, so this is the rate to expect on a new app.

| App | Edits | Faults on `main` | New | Missed | Wrong | Needless | Unclear |
|---|---|---|---|---|---|---|---|
| [sakai-vue](https://github.com/primefaces/sakai-vue) (Vite, Vue, PrimeVue) | 8 | 27 | 16 | 3 → 4 | 13 → 9 | 6 → 2 | 5 → 1 |
| [coreui-free-vue-admin-template](https://github.com/coreui/coreui-free-vue-admin-template) (Vite, Vue, Bootstrap) | 8 | 21 | 14 | 2 → 1 | 4 → 4 | 10 → 7 | 5 → 2 |
| [studio](https://github.com/chrhi/studio) (Next.js, Framer Motion) | 8 | 3 | 1 | 0 → 0 | 2 → 0 | 1 → 1 | 0 → 0 |
| [astro-erudite](https://github.com/jktrn/astro-erudite) (Astro) | 8 | 9 | 9 | 3 → 4 | 1 → 1 | 2 → 1 | 3 → 3 |
| **All** | **32** | **60** | **40** | 8 → 9 | 20 → 14 | 19 → 11 | 13 → 6 |

- **A third fewer faults,** 40 in 118 lines where `main` had 60 in 137. Changes told with no fault at all: 11 of 32, where `main` had 7.
- **About one thing in twelve is still missed,** as on `main`: 9 of 111. The gain is in lines that were wrong, needless or unclear.
- **No gain on astro-erudite,** whose lists and rows have little for a rule to hold on to.
- **One wrong name is counted at each line it stands over.** Eight of the 14 wrong lines are two such names.
- **Our own picture hid 13 more things,** all on studio: sections shown only once they are well inside the window stayed blank on both sides. They are not in the count, as no engine could tell them.

### Fixed from it since

The table above is from before these fixes. No app is unseen after them, so there is no blind number for the engine as it is now. Counted by hand from the new lines, not blind: 24 of the 40 faults are gone, and no line changed in the 144 earlier pairs, nor in how many of the known changes are told.

- **A page called by its first section's headline, a list by the first row in it.** Neither names what is around it any more.
- **Icons a font draws through CSS** (Font Awesome, PrimeIcons, Bootstrap Icons) were not read as icons, so another icon was missed when anything else changed beside it.
- **"Column “Activity” removed" and "Column “Last login” added"** for a heading that was reworded beside a column that went; a column that only came into view said to be new.
- **"“or” moved down"** for what stands between two groups that changed places.
- **"undefined" as a name,** and stray words in an SVG, which no browser draws.
- **"Header added", "Sidebar added"** for a titled box in the page's text.
- **"Redesigned"** where a few lines tell what changed.
- **Sections shown only once they are well inside the window.** The page was scrolled only after waiting for them. Two of the studio edits had come out as no difference at all; taken again, both are told.

## Still open

- **A changed article reaches no page** where the app keeps its articles as Markdown or MDX apart from its pages (Astro's collections, contentlayer): nothing in the code of a page names the file.
- **An app that isn't Vite, Next or Astro has no before and after** ([known issue](../known-issues.md#history-of-changes)).
- **A file an app writes as it is installed is missing from its old versions** ([known issue](../known-issues.md#history-of-changes)). The Vue app does this; its file was put into its copy's history to compare it at all.
- **An icon or a picture with nothing to call it by** is "3 icons changed" or "Picture changed".
- **A picture that went from beside the words of a card to over them** is not told, nor is the colour of a list's numbers, or fields that went from two in a row to three.
- **A list rebuilt as a table** is "Redesigned" and says nothing of the words that changed with it.
- **A number in a badge** is "“8” → “3”", without what it counts.
- **Four icons to press** are "4 buttons removed": an icon with no name has nothing to be called by.
- **A glow drawn by an element inside a button** can be "Drawn otherwise, 200 × 80 px" when the button moves with the page's foot.
