# Each mark on the tree means one thing

Status: built 12 December 2026, released in 0.6.0.
Since then: a page without a vein has a node too, in muted ink at the end of its stem, filled once opened and hollow while pending, as its Sitemap dot is, and no leader; the hollow entry ring is gone, its vein still starting a short way up its stem ([nodes](2026-12-13-tree-nodes-design.md), 2026-12-13).
Since then: with more than one journey the viewer opens on one tree of every journey's pages with a person round it for each user; a page out of the open journey's reach is pale wood and nothing else; a padlock over a person means every journey of theirs needs a sign-in; in the view of everyone the tree draws no nodes ([one tree](2026-12-14-one-tree-design.md), 2026-12-14).
Since then: one mark is a journey's, not a page's: tape round the tree of a signed-in user's journey that has no sign-in that gets in. It means that and nothing else ([sign-in tape](2026-12-13-sign-in-tape-design.md), 2026-12-13).
Since then (14 December 2026): there is no Sitemap panel. The tree is the sitemap, its pages buttons and found by search, and a journey is picked by its tree in the garden and named in the trail of where you are. A search result's dot now says what the Sitemap's did: filled or a ring, in its line's colour.

Since then: a dotted vein leads to a pending node. The solid vein still marks reach through links the browser saw ([routes](2026-12-12-tree-routes-design.md), 2026-12-15).

Since then (17 December 2026): **Reached** went with the Details panel: the tree's veins alone say it ([a page's history](2026-12-16-page-history-design.md)).

Since then (17 December 2026): `src/viewer/outline.js` and `src/viewer/details.js`, named under the files below, are gone with the Sitemap panel and the Details panel; git history keeps them.

## Why

The tree's three marks each looked like they said something, but two of them didn't say one thing:

- **Leaves** grew on every page whose status was `observed`, and a page that moved the browser somewhere else was `observed` with no picture. It was in leaf, and a click on it opened an empty frame: "The browser opened this page but saved no picture." Its hover showed nothing.
- **The vein** ran through every page's wood. It was the route colour of the Sitemap panel and nothing more, so it said nothing about whether a person could get to the page. The graph recorded no navigation at all: `edges` was always empty, and a page hung off the page whose path held its own.

A person reading the tree should be able to trust each mark without opening the page.

## What it does

Each mark answers one question about a page in the open journey:

| Mark | Means | Read from |
|---|---|---|
| **Branch** | The page is in the code | the scan (unchanged) |
| **Leaves** | A picture of it is saved | a picture entry with its file on disk |
| **Vein** | A person can click their way to it | the links the browser saw, followed from the start page |

They stack: a vein implies leaves, since the links on a page are only known once the browser has opened and pictured it. So a page looks one of three ways:

1. **A bare branch**: in the code, no picture. A click shows why and what to do next.
2. **In leaf, no vein**: pictured, but no pictured page links to it. It opens only by its address.
3. **In leaf, with a vein**: a person can click their way there.

### Pictures

- **A redirect is pending.** A page that moved the browser to another route is now `blocked` ("Couldn’t get in"), with the note "Went to /auth instead". It was `observed` without a picture, the one case where an opened page had nothing to show.
- **Every pictured page's links are kept.** The browser already read the links on a page while a pattern page waited for an address; it now reads them on every page it pictures, and keeps each same-origin link as the route it leads to (`links` in `pictures.json`, routes only, no addresses). An entry kept before this, with no `links`, is pictured again once.

### Links and reach

- `applyPictures` turns the kept links into the graph's `edges`, one per link from a pictured page to another page of the same journey: `{ from, to, role, status: "observed", action: "link" }`.
- **The start page** is the page the browser lands on when it opens Home: Home itself, or where Home sent it.
- **A page is reachable** when it is pictured and is the start page, or a reachable page links to it. A page that is linked to but sent the browser elsewhere, or that was never opened, is not: nothing is marked reachable that no browser saw.
- Each page carries `reach`: `null`, or `{ from }`, the id of a reachable page that links to it (`null` for the start page). Its tree parent is preferred when that parent links to it, then the page fewest links from the start, then by path.

### The tree

- **The shape is unchanged.** A page still hangs off the page whose path holds its own. Links no longer pick parents (the viewer used to, had there been any edges), so a navbar that links to every page doesn't flatten the crown.
- **Leaves follow the picture**: a page in leaf has a picture saved, and nothing else is.
- **Veins follow reach.** A page's own stem carries a vein only when the page is reachable. A limb carries a vein only towards reachable pages beyond it that its owner links to. The rules for which line a limb carries are otherwise as before.
- **Coming in from elsewhere.** A reachable page whose tree parent is not reachable, or doesn't link to it, starts its line a short way up its own stem (16 px at full size), with an **entry stop** there: a ring in its line's colour, hollow, on paper, so it reads as a line coming in, not a page. The gap keeps the ring off its parent's stop, where a stem with no limb before it leaves from.
- **Route colours go to reachable pages only.** A page without a vein has no line and no colour, so the palette isn't used up on pages nobody can reach. A line carries on through the first reachable child its page links to; every other reachable child starts a new line, as before.
- **Stops** are drawn for reachable pages only. A page without a vein has no stop, and its label's hairline leader runs to the end of its stem in a muted ink.
- **The Sitemap panel** follows the tree: a page without a vein has no route colour, and its dot is in muted ink.
- **The hover trail** is unchanged: it lights the hovered page's wood from the ground.

### Details

A pictured page gets one fact in the box for the agent: **Reached** "From Pricing", or "Only by its address: no page links here". The start page reads "Where a visit starts".

## Words

Added to the table in AGENTS.md first: "Went to /auth instead" as a redirect's note; **Reached**, "From Pricing", "Where a visit starts", "Only by its address: no page links here".

## Decisions

- **Links seen, not followed.** The browser never clicks (AGENTS.md: it only looks), so a vein says a link to the page was on a pictured page, not that someone clicked it. A link is only drawn where the page it leads to was opened too, so a vein never runs to a page the browser was stopped at.
- **Reach is the engine's, not the viewer's.** `reach` and `edges` are worked out when pictures are applied (`src/pictures.mjs`), so the summary, a saved file and the live garden agree, and the viewer only draws them.
- **The tree keeps its path shape.** Hanging each page off the first page that links to it would make the vein the exact route, but a navbar links to everything and the crown would go flat; the path shape is the sitemap people already read.
- **Redirect as blocked, not source-only.** The browser tried and was sent away: that is "Couldn’t get in", not "never opened".
- **Clicked routes on hover, left out.** Showing the click route from the start page on hover is a change of its own.

## Built from

- `src/pictures.mjs`: links on every picture, redirect as blocked, `edges`, `reach`, retaking entries without `links`.
- `src/viewer/model.js`: parents by path only, colours for reachable pages, `pictured`.
- `src/viewer/leaves.js`, `src/viewer/behind.js`: leaves and the code-behind vein follow the picture.
- `src/viewer/routes.js`: veins, limbs and stops by reach, the entry stop, leaders for pages without a vein; `stemPath` (`geometry.js`) can start partway up a stem.
- `src/viewer/draw-tree.js`: the cross-links, drawn only from edges, which were always empty, are gone, so links seen on pages never lace the open page with dashes.
- `src/viewer/outline.js`, `src/viewer/viewer.css`: the panel's dot.
- `src/viewer/details.js`: **Reached**; no sign-in hint under a redirect.
- `test/fixtures/sample-graph.mjs`: pages in leaf without a vein, a page reached from another branch, a redirect, with reach worked out by `reachOf` from its links.
- Sign up's line changed colour in the sample (colours now go to reachable pages only), and amber reads as gold under the code-behind vein, so that test measures how far the wood's pixels move rather than how gold they are.
