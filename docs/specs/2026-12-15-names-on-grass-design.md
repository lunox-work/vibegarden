# What things are called: helper pages, stuck pages, your whole app

Status: built 15 December 2026, released in 0.6.0. It names what the [paved bed](2026-12-15-paved-nursery-design.md) holds, the pieces on the [ground](2026-12-12-ground-design.md) and the tree itself, and changes the words on their cards.

Since then: a resting seedling takes no pointer of its own, so the name and card come from [its plot](2026-12-15-paved-nursery-design.md) alone. A helper page's own card shows on keyboard focus once its plot is open (2026-12-16). On the first visit the whole app's card shows by itself, once ([welcome](2026-12-24-welcome-design.md)).

## Why

Nothing on the garden said what the rings of soil are, why branches lie on the grass, or whose app the tree shows. Pointing at a plot gave "Sign-in · 3 pages"; a sapling's card spoke of pictured pages and addresses. Someone new to code needs one name for each thing and one plain reason, when they ask.

## What it does

At rest the garden carries none of these words. Pointing at one of three things says what it is: a card in words a child could follow, and, for two of them, something to see.

| In hand | What is seen | What the card says |
|---|---|---|
| a plot of the bed, or a sapling on it | **HELPER PAGES** ("HELPER PAGE" for one) on the grass round the bed's front, at the ground's slant. The blades there stand up and bend flat in one sweep from its first letter to its last, the letters grow up out of them in earth (pale by night), and the blades go on stirring a little. It goes the same way, quicker | "These pages are in your app, but you can’t click your way to them. They only show up when they’re needed, like when someone wants to read the rules." The example fits the plot's kind; a plot named by its path, whose purpose isn't known, has none |
| a fallen piece, anywhere on its wood | its wood lit, the rest of the tree pale but for the stub it left | **Stuck page**: "This page is in your app, but it wouldn’t let us in. It may need someone else to sign in. Once it opens, it grows back on the tree." or "…something went wrong when we tried to open it…", then what the browser saw, small, and the buttons that mend it. A page that only lies beyond a stuck one: "This page is waiting: the page before it got stuck." |
| the trunk, from the ground to the first page's node, and the app's tag on it | light rising from the ground up the trunk and out along every branch at once, a ripple at each page it reaches, then a pause and again. The person whose journey this is waves and shows their plank | **Your whole app**: "This tree is your whole app, seen through the eyes of Member · Signed in. Every branch leads to pages they can visit. Pick someone else on the grass to see theirs." (the last sentence with more than one person) |

- **Where the name lies.** In front, or as little further round as keeps it clear of the people and the fallen pieces; never under 11 px on screen. The tree's labels it would lie under step aside while it shows.
- **The trunk's vein** lights no routes of its own while the whole app is in hand; a click on it still opens the first page. A sapling or plot behind the trunk gives way to the trunk in front of it.
- **On a touch screen** nothing hovers: the first tap on a fallen page shows its card, the next opens it; a tap on the trunk lights the tree, and the tag's card carries the same words; a tap on a plot opens it, with the words under it as a caption.
- **Reduced motion**: the name is there at once, and the light stands still along every branch.
- **Cost.** Nothing is drawn or worked out while nothing is in hand. The name's place is worked out once as it starts. The light is three strokes a frame, whatever the size of the tree, and a circle for each page it is just reaching.

## Decisions

- **Nothing at rest.** Lettering that was always there, softly, was built first and taken out: it added to what the eye has to pass over on every visit.
- **Only the bed has its name on the ground.** Stuck branches and the whole tree had theirs there too at first. The branches lie scattered, so the word moved about and crowded them, where their cards already say it; and a word under the tree says less of "every branch leads to pages" than light running out to each of them.
- **Lettering on the ground rather than a label.** It belongs to the whole ring, where a label would read as one page's. Only the name curves: a curved sentence is hard to read.
- **"Stuck", not "broken".** Often the page is fine and only the sign-in isn't. The words "broken" and "fallen" are still not shown.
- **"Show up", not "pop up".** A pop-up is something else.
- **A forgotten link looks the same as a helper page.** The garden sees only that no link leads to a page, not whether that is meant. A sapling's card asks "Want people to find it?", with **Ask an agent**, and Details still says what was seen ("Only by its address: no page links here").
