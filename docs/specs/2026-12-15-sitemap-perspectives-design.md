# Sitemaps, people and states

Status: partly built. Proposed 15 December 2026. The **Person** and **State** pickers and switching on an open page are built, and so is the shared sitemap, through [one node per page](2026-12-18-one-node-per-page-design.md), all released by 0.6.9. Separate actor trees (`settings.trees`) are not built. Revises each person's own tree (14 December, since replaced by [one node per page](2026-12-18-one-node-per-page-design.md)) and the viewer behavior in [account areas](2026-12-13-account-areas-design.md).

Since then: the **Person** and **State** pickers and switching on an open page are built. Shared route geometry and actor trees remain proposed.

Since then (18 December 2026): the shared sitemap is taken up by [one node per page](2026-12-18-one-node-per-page-design.md), where a page that is someone else's is not drawn rather than muted. Actor trees remain proposed here.

## One sitemap by default

A tree describes the pages of an app. A person describes who is looking at it. Visitor, Member and Admin can all stand around one tree. The wood is laid out once per sitemap from its routes, with one branch and one location per path. Switching people or states turns the view to the selected person and updates the evidence on the tree. The camera and branch positions stay put.

Each page's filled node, leaves, route vein and picture still come from the selected journey. If Admin and Member both open `/projects/:id`, each sees their own version of that page, including the controls their account can use. A route the browser tried or has yet to open keeps its journey's reason. A route reserved for another person stays in the sitemap as muted wood. Its label names who can use it and offers to open the page as that person. A locked tree still offers person and state switching and sign-in.

Use the shared sitemap to place saplings and fallen branches. A page with a reachable variant keeps its place in the crown even if another journey has no link to it or cannot open it. A placement shared by several journeys carries only the selected journey's marks. Check a placement change when new browser evidence arrives, as with a live tree today.

## Separate actor trees

Apps can declare separate sitemaps when actors have structurally different workflows. A recruiting platform might have Recruiting, Job seeking and Client trees. The declaration supplies route ownership and journey membership. Route names, different menus and different permission levels by themselves keep the shared default.

Use `settings.trees` in the app's existing `.vibegarden/tests.json` settings. Each entry has a stable `id`, a display `label`, a list of journey `roles`, and route `prefixes`. For example, the following adds three trees. The default App tree holds the public Visitor journey.

```json
{
  "settings": {
    "trees": [
      { "id": "recruiting", "label": "Recruiting", "roles": ["recruiter"], "prefixes": ["/recruiter"] },
      { "id": "job-seeking", "label": "Job seeking", "roles": ["job-seeker"], "prefixes": ["/jobs", "/applications"] },
      { "id": "clients", "label": "Clients", "roles": ["client"], "prefixes": ["/client"] }
    ]
  }
}
```

- A journey belongs to one tree. The declaration can name an existing journey or introduce an account journey before anyone signs in. Unlisted journeys use the default App tree. Omit that tree when it has no journeys. Existing journey configuration still supplies person and state names.
- A prefix matches a full path segment and its descendants. The longest matching prefix wins. An unclaimed path belongs to every tree, so the start page and shared help can appear in each. Within one tree, that path appears once. The footer's app count still counts a distinct path once.
- Built-in account areas still restrict capture to their account journey. Each such path follows its account's tree when the account journey exists. For other paths, only journeys in the declared tree receive those routes in the graph and picture queue.
- Check IDs, labels, role names and path prefixes using the existing settings validation. Reserve `app` for the default tree. Duplicate IDs, roles or identical prefixes are invalid. Report an invalid declaration through the settings diagnostics and use the shared default. An absent declaration, including in older saved reports, means one tree.

With multiple sitemaps, **Tree** names the current sitemap in the top-left controls. **All trees** opens an overview of the available trees, each labeled and selectable. Selecting one focuses its existing interactive viewer. The overview uses the same route geometry at a small scale. The full labels, page actions, pictures and sign-in controls belong to the focused tree. The viewer continues to open directly on the last selected tree and person, or the default landing journey on a first visit.

## Choosing a person or state

- In the top-left controls, **Person** lists the people in the current tree and **State** appears when the chosen person has multiple journeys. For a tree with one journey and no alternatives, omit the switchers. In an open page, the same controls sit beside the way back to the sitemap. At phone widths they use the viewer's dock and fit within it.
- Click a figure around the tree to see that person in their last selected state for the visit. Activate the current figure to open its state picker if it has more than one state. The keyboard reaches the same controls. The top-left controls indicate the current person and state throughout.
- A state requires a real journey, such as the anonymous `guest` journey or a configured signed-in or context journey. `guest` remains Visitor by default. Naming `guest` and a signed-in journey for the same person puts **Signed out** and **Signed in** under that person. Selecting either uses the journey's existing evidence and session behavior. A sign-in remains an explicit action wherever a journey needs one.
- If the same page exists in the destination journey, switching while it is open keeps that address's page open with the destination journey's evidence and view. If the journey has no such page, return to its tree. A historical comparison stays tied to the journey that opened it and closes when that journey changes.
- Keep `#tree=<journey>` and `#open=<node id>` working. An overview can be shared at `#trees`. A switch records one history entry. Live snapshots keep the selection when its journey or page is still present.

## Data and verification

The graph carries tree membership alongside the existing roles and nodes. The viewer derives one geometry per sitemap from the union of its routes and resolves evidence by journey and path. A viewer placeholder for a reserved route never becomes a graph node, a picture target or a live page for another journey. Route allocation runs before the picture pass. The writes guard, session rules and standalone HTML all use the existing paths.

Check the same URL with different Member and Admin evidence, a reserved admin route, a signed-out and signed-in person, and a platform with declared actor routes plus shared routes. Cover top-left and figure interactions, switching with a page open, focus and browser history, locked and pending pages, and live snapshots. Check the sample and lab at 1440, 1000 and 390 px. Run the app suite and a fresh lab growth for the graph changes and review capture scope and timings.
