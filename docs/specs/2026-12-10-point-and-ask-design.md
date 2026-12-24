# Point and ask: notes on parts of a page, handed to an agent

Status: built 10 December 2026, released in 0.5.0. Verified in a real browser on a throwaway Vite + React 19 app (every part tied to its file and line, at three sizes, through a full `vibegarden test` run), on fixture pages for tagger attributes, lovable-tagger's record and React 18's source, and on the sample preview at 1440, 1000 and 390 px, day and night. Not yet tried on a real Lovable project's synced checkout, or inside Lovable's preview. Fixed 10 December 2026, after a run on a Lovable-built React 18 app with shadcn's `Button`: a part that is a whole component (a shared Button's `<button>`) is named by the component that uses it ("Navbar · Button “Dashboard”", no longer "Button · Button “Dashboard”") and placed where it is used first, then where it's made; checked on fixture fibers for React 18 and 19 and on the sample preview at 1440, 1000 and 390 px, not yet rerun on that app.

Since then (24 December 2026): the notes strip, **Copy request** and **Clear notes** are gone. Edits go in the box under Changes, with one Send ([send to your agent](2026-12-24-send-to-agent-design.md)).

Since then: the button this record calls **Point and ask** reads **Edit page**. `vibegarden pages` is gone: every `vibegarden test` writes the pages file. The live garden's own pictures record parts too (`src/pictures.mjs`). On 12 December the pages file was removed with **Open a change**, so parts reach the garden only from the run's own pictures, never from a builder's preview.

Since then (12 December 2026): the test run was set aside ([the stash](../../stash/README.md)), so parts come from the live garden's own pictures alone (`src/pictures.mjs`), and a picture without parts says "No parts were recorded for this picture."

## Problem

Builders such as Lovable let a person click a part of their app's preview, type what should change and send it to the chat, alongside the chat itself. The garden already shows every page the browser opened, at three screen sizes, but only as pictures: nothing in a report says what is where on a picture, so a person can't point at a part of a page and ask for a change there. They describe it in words instead ("the second button on the pricing card"), and the agent has to guess which code that is.

## What a person sees

In a page's replay, **Point and ask** sits beside **Desktop**, **Tablet** and **Phone** in the address bar. Pressed, the picture becomes pickable: moving over it outlines the smallest part under the pointer and names it in a tag ("PlanCard · Button “Choose Pro”"). A click pins the part with a number and opens a small card:

- **Note 2**, the part's name, and where it is in the code: "In the code: src/components/PlanCard.tsx, line 24", or "Not tied to a line of code". A part that is a whole component, such as a shared Button's `<button>`, is named by the component that uses it ("Navbar · Button “Dashboard”") and lists both places, where it's used first: "In the code: src/components/Navbar.tsx, line 20, then src/components/ui/button.tsx, line 46".
- **Wider part**: the parts around it, smallest first ("PlanCard", "Section", "Main"). Choosing one moves the pin there.
- A box, "What should change here?".
- **Done** and **Remove**.

Several parts, each with its own note, can be pinned, on one page or several, at any size. The pins for the open picture stay drawn on it; the notes strip under the address bar (shown from the moment **Point and ask** is pressed, with "Click a part of the page to add a note." until there is one, so the picture never moves under the pointer) lists all of them: "3 notes · Pricing, Sign up", each row opening its page and its card. The strip offers:

- **Copy request**: the whole request on the clipboard (or selected in a box when the browser refuses), to paste into Lovable's chat, Bolt, Replit or any coding agent.
- **Ask an agent**, in a live garden with agent actions on: the request opens in the same review dialog as a page's or test's, and goes to Claude Code, Lovable's chat or Replit the same way.
- **Clear notes**.

Notes are kept in the browser (`localStorage`, per report) until cleared, so they survive a reload and a live snapshot. A note keeps a copy of its part, so it still reads the same when the next run moves the page.

A picture with no recorded parts (a report from before this feature, a page the run reached by a redirect it couldn't map) says so when **Point and ask** is pressed: "No parts were recorded for this picture. Run vibegarden test again to record them." A test's clip and a change's before and after stay as they are: notes are for pages.

## The request

One request, the same in every place it goes:

```
Make these changes to the app. Each note points at one part of a page, picked on a picture from the run on 8 Dec. The code may have moved since: check each place before editing.

1. Pricing (/pricing), desktop
   The part: PlanCard › Button “Choose Pro”
   In the code: src/components/PlanCard.tsx, line 24
   Picture: /Users/…/.vibegarden/app/shots/guest-3-a1b2c3.png (the part is at 412, 388, 220 × 48)
   Change: Make it say "Start free trial"

2. Pricing (/pricing), desktop
   The part: Navbar › Button “Dashboard”
   In the code: src/components/Navbar.tsx, line 20, then src/components/ui/button.tsx, line 46
   The first place changes this part alone. The second is Button itself: a change there changes every place that uses it.
   Change: Call it Home

3. …
```

The picture line appears where the report's own picture has an absolute path (a saved report or a local agent); a picture opened from a file has none. The journey is named after the page when the app has more than one. Notes are numbered in the order they were made.

## Parts: the element map

Each page picture the browser saves now carries a map of its parts, taken in the same browser state as the picture, right after it:

```js
evidence.elements = { desktop: map, tablet: map, phone: map }   // on a page's browser evidence
map = { viewport: [1280, 800], from: "react" | "tagger" | "attributes" | null, more: 0, items: [item] }
item = { box: [x, y, w, h], parent: 3, tag: "button", role: "button", name: "Choose Pro",
         file: "src/components/PlanCard.tsx", line: 24, component: "PlanCard",
         use: { file: "src/pages/Pricing.tsx", line: 31, component: "Pricing" } }   // a whole component only
```

- **Boxes** are CSS pixels of the viewport the picture shows, clipped to it, rounded. Pictures are taken at scale 1, so a box is also a pixel rectangle of the picture.
- **Which parts.** Visible elements (at least 4 × 4 px, inside the viewport, not hidden or transparent) that are interactive, semantic (headings, images, lists, landmarks, forms, dialogs), carry their own text, or start a component. Wrappers with the same box as a part already kept are left out. At most 120 parts per picture, chosen by kind (controls first, then headings and pictures, then text, then landmarks and component roots) and kept in document order; `more` counts what was left out. `parent` is the index of the nearest kept ancestor, so **Wider part** works on the map alone.
- **Where in the code**, first found wins:
  1. `data-lov-id="file:line:col"`, or `data-component-path`/`data-component-file` with `data-component-line` and `data-component-name`: attributes written by older Lovable taggers and similar tools.
  2. A `Symbol.for("__jsxSource__")` record on the node, which `lovable-tagger` 1.3 sets inside Lovable's own sandbox.
  3. React's development source on the element's fiber (`_debugSource`, React 18 with the development JSX transform, as Vite's React plugins use) and its owner component's name.
  4. React 19, which dropped `_debugSource`: the element's creation stack (`_debugStack`), whose first frame in the app's own modules is a position in the dev server's transformed module. Node maps it back through the module's inline source map (`SourceMap` from `node:module`, one fetch per module a run). On a Vite 8 + React 19 app every part landed on its JSX line.
  Other frameworks have none of these. Their parts still carry their kind, name and box, which an agent can search for. `from` says which source the picture used most.
- **Where a whole component is used** (`use`). `file` is where the element is written, which for a shared component (shadcn's `Button`) is the one `<button>` every button comes from: a request to rename one button would send the agent to the file that changes them all. So when a part is the outermost element its owner component renders (walking up the fiber's `return` chain reaches the owner, `_debugOwner` or its `alternate`, before any other element or the root), it also records the owner's own place (`_debugSource`, or `_debugStack` mapped as above) and the component that owner was used in. Children one component hands another are written where they are and get no `use`. `use` is kept only inside the repository and only when it differs from `file`, so a library component used in the app (sonner's `Toaster` in `App.tsx`) is tied to the line that uses it. The label names `use.component`, and the code place and the request list `use` first.
- **Paths** are made relative to the scanned repository. A path outside it (a library in `node_modules`) is dropped; the part keeps its component name.
- **Where it's taken.** The crawl, for each new page or interface state it captures (`explore.mjs`), and the tablet and phone pass (`profiles.mjs`). Collecting is one `page.evaluate` per picture; a failure leaves the picture without a map, never the run without the picture.
- **Where it goes.** On the page's browser evidence in `flow.json` and `crawl.json` (the agent reads it there too), inlined into the report with the graph, and in the pages file (`vibegarden pages`, every test run) beside each picture, so **Open a change** in a builder's preview brings the parts with the pictures. Maps are about 100 bytes a part; the 120 cap keeps a 30-page app under 1 MB at three sizes.

## Handing over

- **Copy request** works everywhere, including a saved file and a builder's preview: the request is built in the browser by `notesPrompt` in `src/notes.mjs`, which the viewer inlines like `prompts.mjs`.
- **Ask an agent** sends the notes, not the text, to the dev host: `prepare` takes `notes: [{ node, size, part, text, shot }]` in place of `node` and `request`. The host checks each note's page exists in its garden, cleans each part with the same `cleanPart` the viewer uses (lengths, a relative path with no `..`, a positive line), builds the request with the same `notesPrompt`, adds picture paths only for media under its own output folder, and returns it for review as before. Up to 12 notes of up to 1,000 characters each. A notes request never reruns a test.
- **Preview mode** still never sends anything: in a builder's preview the strip offers **Copy request** only.
- **Not done here:** posting into Lovable's editor through its preview frame. Lovable's visual edits talk to its editor over its own private messages, which can change without notice; the connected Lovable account (`send_message`) is the supported way into its chat.

## Decisions

- **Pictures, not the live app.** The garden is opened as a saved file as often as live, and a builder's preview can't reach the app's DOM across origins. A picture with its map works the same in all three. The cost is staleness, which the request states.
- **Parts are copied into notes.** A note keeps its part's name, code place and box, so a later run that renames or moves things never silently re-points an old note.
- **One request for all notes,** in the order made: builders take one message at a time, and one message keeps related changes together.
- **No new look on the tree.** Notes live in the replay and its strip; the tree's leaves still carry only results.

## Out of scope

- Notes on a test's clip or on a change's before and after.
- Sending a cropped picture of each part with the request (whether Lovable's chat takes pasted images beside text is untested).
- Code places for Vue, Svelte and other frameworks.
