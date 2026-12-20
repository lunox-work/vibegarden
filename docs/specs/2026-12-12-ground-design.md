# On the ground: pages to mend, and pages to plant

Status: built 13 December 2026, released in 0.6.0. Builds on [tree marks](2026-12-12-tree-marks-design.md). Replaces the first version of this spec, built 12 December, which floated these pages above the crown on a string.
Since then: a page in an area named for an account (`/admin`) is in that account's journey alone, so it is never pictured as a member and never stands in a member's pot ([account areas](2026-12-13-account-areas-design.md), 2026-12-13). A redirect anywhere but a sign-in (`/home` to `/`, a signed-in `/login` to `/`) is the app as built, not a break: it stays on the tree, pending, its Note saying where it went, and `why: "away"` is gone. A page on the ground draws its way from the ground (hover, selection) from its own foot, not up the trunk through Home (2026-12-13). In a garden, where the ground is a lawn seen from above at an angle, the pieces are round the trunk, to its sides and in front of it, and no longer in a row; one tree alone keeps its row (2026-12-13, with the garden, now one tree: [architecture](../architecture.md#decisions)).
Since then: no page falls for want of a sign-in its whole journey lacks. A visitor sent to sign in is the app as built and stays on Visitor's tree, pending, with no card; a signed-in user's journey with no sign-in that gets in has tape round its tree and one **Sign in**, its pages on the tree behind it. A page falls with why `signin` only in a signed-in journey whose sign-in gets into the rest (**Sign in again**, **Sign in as someone else**). Who no longer follows a sign-in from Visitor, since none starts there. For the first signed-in user of a garden at the app's own address, **Sign in** shows the app's own sign-in over the garden; the Chrome window is behind **Use a separate window**, and is what a second account and a garden on its own port still open. `vibegarden signin` opens that garden in the default browser, and the window with `--window` ([sign-in tape](2026-12-13-sign-in-tape-design.md), 2026-12-13).
Since then: a pot stands far enough out that its sprout's leaves are clear of the tree's wood and leaves, and of every piece already on the ground: in a row it moves further along, in a garden further out along its way round the trunk (`treeRoom` in `ground.js`, 2026-12-13).
Since then: a piece on the ground takes no share of the crown and no weight off the wood it left, so the tree closes up where it was instead of keeping a gap for it. While a picture pass runs a page goes into a pot only if it was in one already, since a page pictured before the page that links to it has no reach yet; the pots go in once the pass is over (`potNow` in `model.js`, 2026-12-14).
Since then: the pot is gone. A page no link leads to grows as a sapling close by the trunk, its own young tree drawn small, and a click brings it up close; the fallen pieces lie beyond the saplings ([paved nursery](2026-12-15-paved-nursery-design.md) and [architecture](../architecture.md#decisions), 2026-12-14). Where this spec says pot, read sapling.
Since then: a fallen page is called a [stuck page](2026-12-15-names-on-grass-design.md), its card saying why in plain words; it takes the pointer anywhere on its wood (2026-12-15).
Since then (20 December 2026): the fallen pieces, their cards and what puts them back still hold. The pot, a sapling up close and Details are gone: a page no link leads to rests on the [paved bed](2026-12-15-paved-nursery-design.md), and Details went on 17 December ([architecture](../architecture.md#decisions)).

## Why

Two kinds of page sat on the tree looking like the pages around them, though each needed something from the person:

- **A page the garden tried and couldn't open** looked like a page not tried yet: a bare branch. On the lab's app the whole Admin branch and Profile sent the Visitor to `/login`. Nothing said these pages had a problem, what it was, or that one sign-in would fix them.
- **A page no link leads to** was in leaf with no vein. That is usually a new feature the agent built but never linked from the app's navigation: it works, and no one can click their way to it.

Each now leaves the tree and rests on the ground beneath it, with a card that says what puts it back.

The first version floated broken branches above the crown on strings. It moved them away from their place, the sky took height so the crown shrank, and strings crossed. On the ground the crown keeps its size, the ground is wide where the screen is wide, and a fallen branch or a potted plant each says what it is.

## What it does

### Fallen: what the garden couldn't open

In the open journey, a page the garden **tried and couldn't open** (`page.broken`):

- **Couldn't get in**: a sign-in form at its address, or a redirect (`/admin` went to `/login`).
- **Sent elsewhere**: a redirect to anywhere else.
- **Picture failed**: an error, the app's not-found screen, a timeout, a picture that didn't save.

A page not tried yet stays bare on the tree. A Visitor page that a signed-in journey opened is not broken: a visitor can't see Admin, and someone can, so nothing is wrong.

- **One piece per branch.** The highest failed page breaks off with everything under it: Admin falls with its five pages, Profile alone. A child that did open goes with its parent and keeps its leaves.
- **Lying in the grass.** The piece keeps the last stretch of its stem, turns to lie along the ground pointing away from the trunk, and flattens into a low band, its twigs pressed down into the grass rather than standing up off it, with a soft shadow under it. Its foot is snapped: bark round a pale, splintered core, as broken wood shows. A short stub stays on the tree where it joined, snapped the same way.
- **Placed by side.** A piece lies on the side of the trunk it grew on, the lowest joint nearest the trunk, side by side outwards.
- **Round the trunk in a garden.** With more than one journey the ground is the garden's lawn, seen from above at an angle, so a row along a horizon would lie flat across it. There the pieces are round the trunk instead (`GROUND_FAN`): on the side it grew on, the first lies straight out to the side, the next turned towards the viewer, the third nearly in front, each pointing away from the trunk and drawn as the lawn is, its depth half its width (`layAt`); a fourth lies a little behind. Never straight in front, where the two sides would meet, or far behind, where the trunk would hide it. Past four on a side, the same places again, further out. The tree's sign stands in front of them (`model.low`), and a cell is sized so the tree in front stays clear of them.
- **Still.** Fallen wood doesn't sway.
- **Labels and Details as before.** A fallen page's label is muted like any pending page, and sits at the end of its stem where it can, so its tick never runs along the wood; a click opens it, and Details says "Couldn't get in" or why the picture failed.

### In a pot: what no link leads to

In the open journey, a page **pictured, but that no pictured page links to** (`reach` is `null`), and that has no page under it a person can reach:

- **One pot per branch.** The highest such page stands in a pot with every page under it. A branch with a reachable page under it stays on the tree, so a vein is never in a pot.
- **A sprout in a small pot.** The page keeps its leaves, since it has a picture, but as a seedling: a slender shoot about half as tall again as its slate pot, with a full clump of leaves at its tip and a short shoot or two near the top. It sways in the wind from its own foot. The pot is shaded as the tree is, lit from the right, with a rolled rim and soil inside.
- **Beyond the fallen.** Pots stand past the fallen pieces, on whichever side has more room. In a garden a pot takes the next place round the trunk on the side with fewer pieces, upright, its shadow on the lawn where it stands.
- **Not when nothing is reached.** A journey with no page reached at all (pictures from before links were kept, or a Home that didn't open) pots nothing: the whole tree would otherwise stand in pots.

### The card

Hovering a page on the ground, or focusing its label, opens a **card** beside it. It replaces the hover picture for that page, and takes the pointer: it stays while the pointer moves onto it. Tab reaches the label, then the card's buttons.

The card reads top to bottom: why, in small capitals beside a hollow ring (a filled dot for a pot, whose page has a picture), over the page's name; the note; then, under a hairline, what mends it: one dark button that leads, anything else quieter beside it (**Sign in as someone else** a text button in the accent, **Ask an agent** outlined), and in a saved file the command in a code well with **Copy** at its end. A fallen page's card hangs below the grass, so the branch it is about stays in view; a potted page's stands beside its label, clear of the pot, where there is room. Either goes above the label when the screen has no room below.

| Case | Card | What happens |
|---|---|---|
| Couldn't get in, as Visitor | **Sign in** | A Chrome window opens on this computer, on the page that failed. The person signs in themselves; the session is saved privately in `~/.vibegarden/.sessions/<app>/member.json`, as `vibegarden signin member` does |
| Couldn't get in, as a signed-in user | **Sign in again**, and **Sign in as someone else** with a name (`admin` filled in) | The saved sign-in ran out, or the page needs another account. The same window, saved under that name |
| Picture failed, or sent elsewhere | **Try again**, and **Ask an agent** where agents are on | Pictures that branch again now |
| In a pot | "No link here yet", "Opens only by its address", **Ask an agent** where agents are on, else "No pictured page links here yet. Ask your agent for a page that does." | The agent's request: "Add a link to Changelog (/changelog) from the page where people would look for it." |

- **The fallen card's buttons are in Details too**, in one block with the **Next:** line, or with the Note ("Note: Went to /login instead") when Next has nothing to add, so a phone, which can't hover, has them and the button never stands alone. A potted page's Details already says **Reached** "Only by its address: no page links here" and has its own **Ask an agent**.
- **While a sign-in waits** the card reads "Sign in in the Chrome window that just opened…" beside a softly beating dot in the accent, and a faint line of light lies along the grass under the fallen branch, a brighter stretch running along it outwards (still, with reduced motion). Five minutes without a sign-in: "No signed-in local session was detected within five minutes", and the branch stays down.
- **Then everything that failed runs again on its own.** Once a sign-in is saved, the garden pictures again every page of that journey and every broken page in every journey: picture, parts and links. **Try again** does the same for its branch.
- **Back on the tree.** A page that now opens rises back to its stub and comes into leaf; one that still fails stays down, its card giving the new reason. A sign-in started from Visitor switches Who to the journey it saved. A potted page is planted on the tree, vein and all, once a picture pass sees a link to it.
- **Where it can't run.** A saved garden file, or a garden in an app builder's preview, has no Chrome window to open: the card gives the command (`vibegarden signin member`) with **Copy**.
- **No command the garden can run itself.** Wherever the site would name `vibegarden signin`, a live garden has the button instead: a signed-in journey's page not opened yet, because no sign-in is saved for it, has **Sign in** under its **Next:** line in Details and in its empty frame, and the line reads "Sign in once: the garden then pictures this journey's pages."; a page sent back to sign in reads "Ask your agent which account can open it, or sign in again." over **Sign in again**. A fallen page's buttons are in its empty frame too. "Start your dev server…" stays words: without the dev server the garden isn't live to press a button in.

### Knowing the person signed in

`vibegarden signin` counted a sign-in only when `/api/auth/get-session` answered with a user. An app that keeps its session in the browser's storage (Supabase, which apps built in Lovable use) never answers there, so it waited five minutes and gave up. Both the command and the button now open the window on the page that failed (Home for the command) and count a sign-in when:

- the window is back on the app with no sign-in form, and its cookies or storage changed and stayed so, or
- the session endpoint answers with a user.

With a page to aim for, the saved state is then checked once: a browser with it opens the page in the background, and only a page that opens counts. The command without a page also needs a sign-in form to have been seen first.

## Decisions

- **Tried and failed only, on the ground.** Laying every pending page down would put a first run's whole tree in the grass before a picture is taken.
- **One piece per branch.** It keeps the sitemap's shape, and one card per piece.
- **Unlinked pages in pots, not bare.** They have a picture, so they stay in leaf; the pot says they aren't planted in the app's navigation yet. "Leaves mean a picture" still holds on the ground.
- **The engine decides, the viewer draws.** `applyPictures` sets `page.broken` (`null`, or `{ why: "signin" | "away" | "failed", reason }`) and `page.reach`, so the summary, a saved file and the live garden agree. Which pages leave the tree, and how they lie, is the viewer's (`buildModel`, `ground.js`).
- **Still pending, still in leaf.** A fallen page is pending in the data and in words; a potted page is opened. Lying down or potted is a look, as leaves are.
- **The person signs in, never the garden.** The picture browser still only looks. The sign-in window is the person's own, on the app at localhost, opened only when the garden on this computer asks.
- **A button on the tree.** The leafy tree kept twigs and leaves free of buttons. The card is a page's, like its label.
- **No red.** Stubs, splinters and the pot are bark and slate; a terracotta pot would read as red.

## Built from

- `src/pictures.mjs`: `broken` on each page, cleared for a Visitor page another journey opened.
- `src/signin.mjs`: one `openSignin({ app, who, path })` for the command and the host, with the detection above.
- `src/host/mend.mjs`, `src/host/core.mjs`: `POST /vibegarden/mend/signin` (`{ who, path }`) and `POST /vibegarden/mend/retry` (`{ role, paths }`), with a token, one sign-in at a time, never in preview; progress on the events stream as `mend`.
- `src/garden.mjs`: saved sign-ins join as journeys; `retakePages(keys)`; after a sign-in, every broken page retaken.
- `src/viewer/model.js`: which pages leave the tree (`n.off`: `"fallen"` or `"pot"`) and their own stems (`breakOff`, `n.lie`).
- `src/viewer/ground.js`: laying them down (`settleGround`, `lieDown`, `snap`), the stub, splinters, pots and the waiting line. `sway.js`: fallen wood still, a cutting swaying from its own foot. `reshape.js`: a move carries a piece's foot. `theme.js`: the pot's slate.
- `src/viewer/mend.js`: the card and its buttons, used by `details.js` too.
- `test/fixtures/sample-graph.mjs`: a broken Admin-like branch, a failed picture, and Changelog with no link to it.

## Words

Added to the table in AGENTS.md first: **Sign in**, **Sign in again**, **Sign in as someone else**, **Try again**; "Sign in in the Chrome window that just opened…", "Signed in. Taking the pictures again…"; the card's aria label "<page>: couldn’t get in" or "<page>: no picture"; in Details, the Note over a button as "Note: Went to /login instead"; for a pot, "No link here yet", "Opens only by its address", the aria label "<page>: no link here yet", and the agent's request.
