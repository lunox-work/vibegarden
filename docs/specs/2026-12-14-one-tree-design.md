# One tree, a person for each view of it

Status: built 14 December 2026, released in 0.6.0. Replaces the garden of 13 December (every journey's tree in a grid of fenced cells; in git history), whose lasting decisions are now in [architecture](../architecture.md#decisions). Changes [sign-in tape](2026-12-13-sign-in-tape-design.md): no cordon round a tree; a person who needs a sign-in is locked.
Since then (15 December 2026): the viewer opens on the active journey’s interactive tree. The **Journey** menu and the people around the tree switch journeys directly. The Everyone view and its zoom-out gesture were removed.

Since then (14 December 2026): choosing someone no longer turns the ring or walks them in. The people stay where they stand and the lens goes round the tree to stand behind them, going in as it goes round, in one move; the lawn turns under it with the people on it, while the tree, its ground and the placard face the lens. In a person's view a pointer on anyone shows their plank, and an unlocked plank under the pointer says "Click to see the app as Visitor" (not for the person whose view is open). The points below that this changes are updated.

Since then (18 December 2026): every view is this one tree again, the same shape whoever looks, with only its marks changing ([one node per page](2026-12-18-one-node-per-page-design.md)); the own shapes of 14 December are gone.

## Why

The garden drew a tree for each journey. In a real app those trees are nearly the same: on the lab's app Visitor and Member have the same 22 pages, and Admin has those and seven more under `/admin`. Three trees that differ by a branch read as three apps, and the eye goes looking for differences that are mostly not there. The app is one sitemap; what changes is who is looking at it.

## What it does

With two journeys or more the viewer opens on **one tree** on a round lawn, with **a person standing round it for each user**: Visitor, Member, Admin. Each person is a point of view. Clicking one takes the lens round the tree until it stands behind them, and in over their shoulder to the tree as they see it; no one moves. With one journey there is no lawn and no people, and nothing changes.

### One tree

- **Every page of every journey, by its path.** The tree is the union of the journeys' pages. Each person's view is that same tree, with their own pages on it. A page another journey has and they don't (Admin's `/admin` from Visitor's view) is **out of their reach**: its wood is drawn pale, close to the paper, with no node, no label, no leaves, no vein and no pointer. It is part of the shape and nothing else.
- **The same shape in every view.** Placement already follows paths alone; the little turns that make a branch its own are now seeded by the path too, not by the journey's page id. A piece goes to the ground only when **no one** could open it (fallen in every journey that tried it) or **no one** can click their way to it (pictured, and in a pot, in every journey that tried it). A page one person couldn't open stays on the tree in their view as a pending branch, and its card ([on the ground](2026-12-12-ground-design.md)) still says what puts it back.
- **Changing view keeps the tree.** The wood stays where it is. The new person's leaves grow in from their pages' bases, the old person's fade, and pale wood darkens or pales, in about two thirds of a second. Labels fade out and back in for the new view.

### The ring of people

- **One person per user,** in `journeyOrder`: Visitor first, then Member, then other accounts. A user with several states (Member · Signed in, Member · Owner) is one person; the **State** row picks among them inside their view.
- **Evenly round the tree,** on a circle on the ground seen from above at an angle (the garden's 2:1 view), the person whose view is open in front, towards the viewer; three people stand 120° apart. The circle is wider than the crown's foot and whatever lies on the ground round it.
- **Drawn as the garden's things are:** standing figures, stylised, without faces, in weathered clothes lit from the right, each with a soft shadow on the lawn to the left, standing on a ring of trodden grass round the tree (no stones: they read as clutter round the people). Each user wears their own colour from the blues, plum, violet, ochre and ink (never green or red, which are the leaves' and the results'). People behind the trunk are drawn before the tree, people in front after it.
- **Under each person, a plank,** as the garden's signs: the user's name over their state ("VISITOR" over "Signed out"). It is a button, read aloud as "Visitor · Signed out: see the app as Visitor".
- **Locked.** A user none of whose journeys can be opened yet (every one needs a sign-in, `taped`) stands greyed out, as a character not yet unlocked in a game: a flat slate silhouette with a padlock over their head. Their plank reads the name over **Sign in**, and the button says "Admin: sign in to see the app as Admin". A small **Sign in** stands over the padlock (the tape's button, [sign-in tape](2026-12-13-sign-in-tape-design.md)). A click on the person, their plank or the button opens the app's own sign-in over the garden where it can (`sheetFor`), else the Chrome window; a saved file shows the command to copy.
- **Unlocked.** When a sign-in gets in, colour fills the silhouette from the feet up, the padlock springs off and fades, and the person gives a small hop. If the person had been clicked to sign in, their view then opens.

### Two views

`gardenView` keeps its meaning: everyone, or one person's view.

- **Everyone** fits the lawn, the tree and the people. The tree is drawn quietly in the view of the person in front: no labels, no nodes, no route veins, no pointer on the wood. It sways. Hovering a person lifts them a little, the others step back, and an unlocked one waves; a click on the tree enters the view of the person in front.
- **One person's view** is today's tree, labels, nodes, hover, cards and sway, fitted with the person who is looking, standing where they stood on the ring with their back to the lens at the foot of the frame. The others stay on the ring, faded; a pointer on any of them shows their plank. The lawn stays under the tree; there are no roots.

### Getting about

- **Esc** goes from an open page to the tree (as today), then from one person's view out to everyone.
- **f** goes out to everyone from a person's view. So does a wheel turned outwards once the tree is whole on screen, or a pinch well past it. Everyone's view itself doesn't zoom: a wheel or a pinch there does nothing, and a click on someone is the way in.
- **The trail of where you are**, top left (in the dock on a phone): in a person's view, **Everyone** with the house (tooltip "See everyone round the tree"), then the journey, "Member · Signed in", its state a small choice when the user has more than one, the only way to Owner or Collaborator now that there is no Who and State; over an open page, the house to everyone, the journey back to its view, then the page.
- **The address**: everyone is the address with no hash, a person's view `#tree=<journey>`, an open page `#open=<node id>`. Each move is a step in the browser's history, so Back and Forward take the lens round and go in and out, and a copied address opens that view.
- **Search** in everyone's view shows, on the one tree, the way up from the ground to each page it finds; `#open=` and a search result take the lens round and go into that page's view first.
- **Opening:** everyone, with the person chosen last time (`localStorage`) in front.

### Animation

- **First draw:** the tree grows as it always has; each person rises out of the lawn with a slight overshoot, one after another, as the wood reaches the crown.
- **An invitation, until someone is chosen:** once everyone has risen, each person in turn round the ring, from the one in front, has a ring of light open on the lawn under them, two rings one after the other; an unlocked one turns to the viewer and waves, a locked one's padlock bobs and catches the light. It plays again every eleven seconds, starting three and a half seconds after the pointer was last on someone. Under the lawn, below any plank near the middle, a line in muted italics with a small pointer says "Click someone to see the app as they see it" ("Tap someone…" on a touch screen). Choosing anyone (a click, a plank, Who or State, a page from the Sitemap) ends it for good in this browser (`localStorage` `vibegarden:met`). Under reduced motion only the line shows.
- **Under the pointer:** the person lifts and waves and the others step back (as below), the grass under them glows, and a band of warm light runs across the lawn from their feet to the tree's foot: what they look at. An unlocked plank's tooltip says "See the app as Visitor", and a line in italics under it says "Click to see the app as Visitor" ("Tap…" on a touch screen).
- **At rest:** every person breathes, a slow rise and fall of a hundredth of their height, each at their own pace; heads turn now and then.
- **Choosing:** the lens goes round the tree the short way, 0.7 s to 1.3 s by how far, eased at both ends, and goes in over the same time and ease, so it reads as one move of one camera; a turn that takes over from one under way leaves at its speed. The lawn's grass and pools of light turn with it, and the people are seen from the side the lens is on; no one walks. The tree's view changes as the turn begins. People walk along the ring only when their places change (a user joins or goes).
- **A page opening and closing:** as before, the tree docks into the round button beside the open page and grows back out of it; its lawn goes with it, so the button shows the tree on its grass, while the people sink into the lawn and fade in about a tenth of a second, and rise back out of it as the tree returns. Their planks and the line under the lawn fade with the tree's motion.
- **Coming to need a sign-in** (a sign-in that ran out): the colour drains from the person and the padlock drops onto them from above with a small bounce, where the tape used to fade in round the tree.
- **Out:** the camera goes out, the person in front walks back to the ring, and the others come back to full strength.
- **Locked:** a click shakes the padlock before the sign-in opens. Unlocking is above.
- Under reduced motion people stand still, turns and walks happen at once, and the colour of an unlocked person comes in at once.

### A live garden

A snapshot rebuilds the one tree as today (reshape, `reshape.js`); people keep their places by user. A new user joins the ring at the back and the ring spreads evenly round, eased. A person who becomes locked greys over a quarter of a second; one who is unlocked fills in as above.

## How it is built

The camera works in the tree's own coordinates as it did before the garden: its foot is the origin. Nothing is drawn by moving the camera; `withTree`, `anchorAt` and the grid go.

- `model.js`: `viewPages(role)` gives a journey's pages for the tree: with one journey its own; with more, its own plus a stand-in for each path only other journeys have (`absent: true`, `id` `absent:<role>:<path>`, `status` `source-only`, no evidence). `buildModel` seeds a page's turns by `hash(page.path)` and its roots by the graph's name. `n.off` comes from `sharedOff(path)` with more than one journey: fallen when every journey that tried the path has it broken (a journey that never opened it, or that needs a sign-in for every page, has no say); in a pot when some journey pictured it and every journey that tried it pictured it, not reachable, with no reachable page under it (by path). Segments and limbs know `absent` (a limb when every page it carries is), and `woodColour` blends them most of the way to the paper.
- `points.js`, `sections.js`, `routes.js`, `search.js`: an absent page has a hidden button and is never laid out, hit, drawn as a node, searched or collared.
- `garden.js` (rewritten): `layoutGarden` builds the people (`garden.people`, one per user: role, user, state, label, locked, colour, place on the ring) and the ring's size from the model (`ringRadius`: the crown's foot and the ground's reach); `gardenFit` fits everyone; `treeBox` gains the near person in a person's view; the round lawn (`drawLawn`: the shadow on the paper, a soil side round the near half, the turf's edge, bands from back to front, pools of light and shade, grass, its lip); `enterTree(role)` (turn, change view, fly in) and `leaveTree()`; `personAt` for the pointer; `setGardenHot`.
- `people.js` (new part, after `garden.js`): drawing a person (`drawPerson`: shadow, legs, coat, arms, head, hair, the lit side; greyed, the padlock; waving, walking, breathing, rising, filling), their motion each frame (`stepPeople`: the ring's turn, the walk in and out, hover, wave, fading, greying), the planks (`renderSigns`, `positionSigns`) and the locked ask placed over the padlock (`positionTapes` in `tape.js`).
- `fence.js` goes: no fences, trails or grid.
- `tape.js`: no cordon is drawn. `renderTapes` builds the ask for every locked user's journey; it stands small over the padlock in the everyone view and over the tree in that journey's own view, as before.
- `selection.js`: `setRole(name, { keep })` with a garden changes the view of the one tree (`povFx`: the old model drawn over the new on a layer, fading, while the new leaves grow); **Everyone** replaces **Whole garden**.
- `draw-tree.js`: `draw()` draws the lawn and the people behind the trunk, the tree, then the people in front; in the everyone view the tree is quiet.
- `input.js`: a person under the pointer is hot; a click enters their view or asks for their sign-in; a click on the tree in the everyone view enters the front person's view.
- `live.js`, `sway.js`, `main.js`: as above; the tree sways in both views.

## Decisions

- **One tree, not a tree per journey.** A journey's tree differed from the next by a branch or two; drawn side by side they read as different apps. One shape, seen by different people, puts the difference where it is.
- **Branches out of reach stay, pale.** Leaving them out would change the shape from view to view; drawing them as pending would say the person could open them. Pale wood with no node says "part of the app, not yours".
- **The ground holds what no one could open.** A piece falling per view would move the tree's shape between views. A page one person couldn't open is pending in their view, on the tree, and its card still asks.
- **People, not signs or tabs.** A view is someone's; a person standing round the tree says so without words, and a greyed one says "not yet" the way a game does.
- **Show that people can be clicked, on the lawn.** A first visitor doesn't know a figure is a button. A coach mark or a tour over the garden would cover what it points at; the people instead do it themselves, in turn, as someone in a game turns to the player before they are picked, and a single line under the lawn says it in words. It stops for good once someone is chosen, so it never nags.
- **One person per user.** States of one user are the same person in another relation to a record; a ring of six people for three users would be a crowd.

## Words

Added to the table in `AGENTS.md` as "the people round the tree": **Everyone** with its tooltip "See everyone round the tree", first in the trail of where you are, and the trail's state choice labelled "State"; a plank's aria label "Visitor · Signed out: see the app as Visitor", a locked one's "Admin: sign in to see the app as Admin", its visible state **Sign in**, its tooltip "Sign in to see the app as Admin"; an unlocked plank's tooltip "See the app as Visitor"; the line under the lawn until someone is chosen, "Click someone to see the app as they see it" ("Tap someone to see the app as they see it" on a touch screen); the canvas in the everyone view, "Your app's sitemap as one tree, with a person round it for each view of it". "Whole garden", the tree signs' "open its tree" and the garden's canvas label go. The words "POV", "view of", "locked" and "unlocked" are not shown. The rule for the garden's marks in `AGENTS.md` becomes the rule for the lawn and the people.

## Testing

- `test/render.test.mjs` on the sample with Member, Visitor and Member · Owner: the viewer opens on everyone; two people (Member's two journeys are one person) in `journeyOrder`, with planks; a click on Member's plank turns Member to the front and enters the tree, labels showing; Esc goes back; the shape (every page's place) is the same in each view; on a sample where Admin has a page Visitor doesn't, Visitor's view has it absent, with no button that shows and no node hit; a locked person's plank and **Sign in**; one journey has no lawn, no people and no **Everyone**.
- The tape tests use the ask over a locked person; `test/e2e.test.mjs` and `test/apps/run.mjs` click a person's plank where they clicked a tree's sign.
- By eye at 1440, 1000 and 390 px in `npm run preview` and in the lab's garden (`npm run lab`), day and night, with **timings**.
