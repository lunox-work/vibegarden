# Faster to ten changes worth opening

Status: built, 19 December 2026.

## Why

A first run on a real app (339 commits, two journeys, every old version on packages of its own) listed its first change at 1.5 min, its fifth at 17 min and its eighth at 30 min, then stopped comparing ahead at 40 min after three changes in a row took over 90 s, and listed every page-changing change of the history as a button nobody had checked. Of 129 pages compared, 11 looked different, 57 the same and 61 "unsure". Member, whose pages that app opens to anyone, was compared again for every change.

## What changes

1. **A page that scrolls inside its own shell is pictured whole.** The app's layout scrolled inside a box the height of the window, so every capture was `cut` and any page whose HTML differed with nothing outlined was "unsure". Before it is measured and copied, each such box and the boxes around it are let out to their full height (`unroll` in `src/change-capture.mjs`), on both sides alike. A page still taller than 12,000 px, or with a box that won't let out, stays `cut`.
2. **A journey that opens pages as a visitor does is compared once, as Visitor.** One with no saved sign-in whose demo login doesn't get in (`needsSignin`, `role.demo.state` not `"ready"`) sees what Visitor sees on every page Visitor has. Ahead, it compares only its pages Visitor doesn't have. The host says so (`comparisons.asVisitor`: the journeys), and the list opens those pages in Visitor's journey, named as Visitor's. Once a sign-in is saved or a demo login gets in, the journey is compared as itself.
3. **What may show something first.** A change whose every file can't be drawn (tests, docs at the root or under `docs/`, lint, format and CI settings) is finished with no version started. The rest of the window is taken in blocks of 20, newest block first, and within a block those most likely to show something first: a prompt, a subject that says `feat`, `style`, `ui`, `layout` or `design`, or a style sheet changed; then the rest; then a subject that says `chore`, `refactor`, `test`, `docs`, `lint`, `format`, `ci`, `build` or `deps`. A change found further back joins the list in its place by date, so the list no longer stops at its third grey row: every change in, and the newest three still on their way in grey.
4. **Stopping ahead keeps the list as it is.** Three changes in a row that take too long still end the run, but a page nobody compared is left out, not made a button. The round that installs a version's packages has twice the deadline, the install being part of it.
