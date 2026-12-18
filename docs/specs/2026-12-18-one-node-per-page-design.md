# One node per page, one tree drawn once

Status: built 19 December 2026 (unreleased), in four steps on one branch. As built: a page is someone else's by the browser only when another journey opened it (one nobody opened stays a gap); a guard counts only where a journey's own fields name the value it reads; what falls or grows as a sapling is decided across journeys, once every journey's pictures are in. Supersedes each person's own tree (2026-12-14-own-shapes-design.md, deleted; its lasting decision is under "One shape whoever looks" in [architecture](../architecture.md#decisions)) and takes up the shared sitemap of [sitemaps, people and states](2026-12-15-sitemap-perspectives-design.md), whose separate actor trees (`settings.trees`) stay proposed. Generalises [account areas](2026-12-13-account-areas-design.md).

## Why

The graph holds a node for each page in each journey, and the viewer builds a tree for each journey. In a real app those trees are the same pages: in the app suite's hiring app Visitor, Candidate, Client and Recruiter each have the same eight. So:

- Choosing another person redraws the same pages in another shape, and the trees look almost alike.
- The same page can have two names (its path's in one journey, its heading's in another that opened it) and two places (on the tree for Visitor, on the ground for Member).
- A page that sends a client away because it is a recruiter's is drawn as a gap in the client's tree.
- The wood, the leaves and the layout are worked out once for each journey.

A page is one thing in the app. It gets one node, and what each journey found there is kept on that node.

## What changes for a person

- **One tree.** Every page has one branch in one place. Choosing a person turns the lens to them and changes the marks: leaves, nodes, veins, a label's status, and the picture an open page shows. Nothing is laid out or grown again.
- **A page that is someone else's is not drawn for this person.** No branch, node or label. Wood that still carries a page they have stays, and nothing else moves. Search still finds the page, says whose it is ("Recruiter's page") and goes to that person on a click. The footer counts every page once.
- **One name for a page,** whoever is looking.
- **The ground is the same for everyone.** A page lies on the ground, or stands in a pot, only when that is so in every journey that has it. Otherwise it stays in the crown, pending for the person it failed for, with its card.

With one journey nothing changes.

## Whose page it is

A page is not a journey's (`not`) for one of two reasons, each kept with its evidence:

- **The code says so.** A check for a kind of person in the page's own file or its layouts (`persona !== "client"`, `<ProtectedRoute roles={["seller"]}>`), which `readPeople` in `src/people.mjs` already reads with its file and line: the page is for the kinds it lets in. An area named for an account (`/admin`, `areaOf`) is the same case. Known before anyone signs in, and no browser opens the page as anyone else.
- **The browser saw it.** A signed-in journey whose sign-in gets into other pages was sent from this one to a page that isn't the sign-in ("Went to / instead").

Never for these, which stay pending with their reason, as the evidence rule asks: a visitor stopped at sign-in, a journey that needs a sign-in, a page that failed or answered an error, a page not yet tried.

A wrong read of a guard hides a real page from that person's view. Search still finds it and says why. A setting to overrule it is left until a real app needs one.

## The data

`flow.json` becomes `version: 2`.

```json
{
  "id": "route:3f2a9c1b7d4e",
  "type": "page",
  "path": "/jobs",
  "label": "Open jobs",
  "evidence": [{ "kind": "source", "file": "src/routes/jobs/+page.svelte", "line": 1 }],
  "lastChange": { "at": "…" },
  "views": {
    "recruiter": { "status": "observed", "reason": null, "evidence": [{ "kind": "browser", "url": "…", "screenshot": "…" }], "reach": { "from": "route:…" } },
    "client": { "status": "source-only", "reason": null, "not": { "by": "code", "file": "src/routes/jobs/+page.server.ts", "line": 4, "for": ["recruiter"] } },
    "guest": { "status": "blocked", "reason": "Went to /login instead" }
  }
}
```

- **On the node, once:** `id` (`route:<hash of the path>`), `path`, `label`, the source `evidence`, `lastChange` and the change behind it.
- **Under `views`, for each journey:** `status`, `reason`, the browser `evidence`, `reach`, `broken`, `sketch`, `coming`, and `not` (`{ by: "code", file, line, for }` or `{ by: "browser", landed }`). Every journey has an entry for every page.
- **`label`** is the path's name (`title`), or the page's own heading from the first journey in `journeyOrder` that opened it, under the rule `applyPictures` has today (not when another page already has that name).
- **`edges`** stay one for each link a journey saw: `{ from, to, role }` between page ids.
- **`roles`** are unchanged.
- **`pictures.json` and the picture files** are unchanged: they are keyed by journey and path already.
- **An old address** `#open=route:<role>:<hash>` opens that page for that journey.

## How it is built

Four steps on one branch, a commit for each with its tests green, gathered into main together. The work can stop after any of them. It starts once [the incremental garden](https://github.com/lunox-work/vibegarden/tree/incremental-garden) is in main, since that work rewrites `src/garden.mjs`, `src/pictures.mjs` and the two largest test files this touches.

1. **Accessors, no change of format.** Everything that reads a page for a journey goes through two helpers: the pages of a journey, and one page's view for a journey (in `src/graph.mjs` for the engine; in `core.js` for the viewer, which can't import). Behaviour is the same, and the tests pass unchanged.
2. **The format.** `buildGraph` makes one node for each path. The helpers, the writers (`applyPictures`, `reachOf`, `brokenOf`, `signinOf` in `src/pictures.mjs`; `coming` in `src/garden.mjs`) and the fixtures change. The viewer still builds a tree for each journey, from the helpers. `/admin` areas move to `views[journey].not` with `by: "code"`.
3. **The viewer.** `buildModel` builds one model from every page, placed and bent by its path alone; `buildTree`'s journey salt, `wholeSides`, `viewPages` and the move between shapes on a change of person go. Marks read the active journey's view. `reshape.js` stays for a live snapshot. The lawn and the camera's fit are worked out with the model. Fallen and sapling follow every journey that has the page (`sharedOff`).
4. **Someone else's pages.** `not` from the code for every kind of person `readPeople` finds, and from the browser. `wantedPictures` leaves out a page that is `not` a journey's by code. The viewer doesn't draw it for that person; search finds it.

Steps 1 to 3 give one node for each page and a tree drawn once. Only step 4 changes which pages a browser opens.

## What it touches

About 37 of 161 source files read a page's journey or its fields: `src/pictures.mjs` and `src/garden.mjs` most, then `model.js`, `tape.js` and `pending.js` in the viewer, and a few places each in 24 other viewer parts, the sign-in report, the visual history, notes, the hosts and the demo login. The scan, routes, last change, Changes, the writes guard, sign-in and `init` are not touched. Nothing outside the repository reads `flow.json`.

## Checks

- Step 1: the unit tests and `npm test`, unchanged.
- Step 2: `test/graph.test.mjs`, `test/pictures.test.mjs`, `test/garden.test.mjs` and the sample fixture rewritten for the one node; the viewer tests unchanged in what they expect.
- Step 3: `test/render.test.mjs` for a change of person that moves no wood, one name and one place for a page, an old address, Back and Forward; the sample and the lab at 1440, 1000 and 390 px.
- Step 4: `test/people.test.mjs` and `test/pictures.test.mjs` for both reasons and for each case that stays pending; the viewer's search; the app suite, whose expectations change since a journey opens fewer pages (the commit says which); the lab grown from zero, with its timings.

## Docs

`docs/architecture.md` (the graph, Journeys, Evidence and status, the viewer parts, and "One active journey" under Decisions), `docs/viewer-rules.md`, `docs/words.md` for "Recruiter's page", and the gaps rule in `AGENTS.md`, whose `/admin` exception becomes any page that is someone else's. The own-shapes spec is deleted when step 3 is built, its lasting decisions moved to Decisions.

## Not in this

- Separate trees for apps whose actors have different sitemaps (`settings.trees`).
- Pictures for Owner and Collaborator. They become views like any journey and stay pending.
