# Changes that say what changed

Status: built 16 and 17 December 2026, released in 0.6.2.
Since then (17 December 2026): `src/change-html.mjs` is `src/visual-history.mjs` and the viewer's `change-html.js` is `visual.js`, the names the visual history goes by, and the changes on the person's screen are read before the rest.
Since then (17 December 2026): a rule is shown [before and after](2026-12-17-logic-before-after-design.md), as a dashed tag on its field or link where that is certain, else two cards, with its code; still never an outline.
Since then (24 December 2026): a line with a place on the two pages has that outline before it, small and grey, in its colour while the line is pointed at or chosen (for a rule, its four corners), and the hint says to hover.
Since then (24 December 2026): "Looks different here" is gone. A place no line explains is looked into (`src/change-reasons.mjs`): rarer styles, words styled in their line, what `::before` and `::after` draw, where it stands and its size, then what the pictures show. A place where only the smoothing of an edge differs is no change.
Since then (24 December 2026): one that moved in a part that stayed where it was, such as a heading in its table cell, says how far, where it only looked different.
Since then (24 December 2026): the card of a change says none of these lines, at rest or opened, nor its files or its commit's number; they are over the two pages. The commit is an icon in the time's place while that is pointed at.
Since then (24 December 2026): a place of at most 40 px is shown five times larger in a glass beside it, while it or its line is pointed at (from 25 December 2026 never at once: the pages stand at their usual size). A reason seen only at places that small marks each of them, and not the whole part.
Since then (25 December 2026): every change is outlined on both pages from the start, each in a colour of its own that its line wears too; a line pointed at or chosen shows its places alone, under the veil. A change’s head has a button for every page it changed, none folded. The lines stand in a row for each part, its name before them, and the hint to hover is for a screen reader alone.
Since then (25 December 2026): what many probes on made-up pages found silent, missed or wrongly said. The same said of three or more cards that stand together is one line under what they stand in, and a line several say alike is said once with how many places. One thing that made others narrower (a sidebar, a padding) is said alone, else “Content narrower”. “In a row” goes by the boxes as wide as each other, and says nothing of a row that wasn’t full. A look that went from words to the box round them is no news; a line, a border or a ground put round what was there says which it is, round what. A column whose first row has no words, or several columns at once, are columns. White to the lightest grey is seen where all of a place is another tint. Words in no picture of the page (a closed menu, a folded answer, what a box cuts off, a frame’s address) are in a print of the page, so a change of those alone isn’t taken for none. A button shown or held back by a test the code can’t say plainly never reads as shown to “everyone”; what holds a button off, what a page sends people away for, how a list is sorted and how much of it is shown have lines; one value many files share is one line, on all their pages. A change beside a wider sidebar, an added part or a taller header is said still. A card pushed down takes its shadow along, a header’s line isn’t told of what is under it, a sidebar as tall as its page isn’t taller for it, and a row of a table is paired only with one that shares a word or has as many cells.
Since then (26 December 2026): what real and made-up commits of public apps showed, judged against their pictures ([run](../runs/2026-12-26-judged-changes.md)). A table is read by its columns: one that came, went, moved or was renamed, one written otherwise, rows closer together, other rows or another order are a line each. Cards that gave way to others, and a note in the place of a list, are said as that and not as a redesign. Something that went to another part says where it was. A card with no heading is named by its first words or its title bar, never by a number. What follows from another change says nothing: the border under all but the last of a list, what stands in the middle or hangs from the page’s foot, a switch’s knob, what scrolled out of its box, words that went elsewhere as they were, a glow behind the page. A see-through `<input>` under a floating label is a field, told by its label, and the pieces of its frame are it; an icon cut out by a mask is a picture. “Restyled” says the two things seen first, and buttons that went to the other side, a field or a button that fills its form, and an icon that went beside its title are lines.

A change opens as Before and After with boxes over what differs. The boxes don't say what happened, a page that is new is left out, and a rule the page doesn't print (an upload limit) never shows. This design gives every change a kind and says it in a line:

| | The change | Before | After | The line |
|---|---|---|---|---|
| A | A page appears or goes | an empty frame, "Didn't exist yet" | the page | New page |
| B | Something on a page looks different | its container outlined, with what went marked | the same container, with what came or changed marked | Plan card: title larger, 18 → 24 px; "Trial" removed; button added |
| C | The app follows another rule | the page | the page | Max upload size: 10 MB → 100 MB, from the code |

All three come from git, the two versions of the code and the two frozen pages. No model is asked, nothing is set up and nothing is clicked, so the same two versions and the same data give the same lines.

## What was measured

On 16 December 2026, on the lab's app, with the newest twelve changes. Eight of them touch a page.

- **The result holds still.** Four runs from nothing, two of them with up to 2.5 s added to each request to the backend, gave the same verdict for all 405 comparisons.
- **Most of it is missing.** One change of the eight had a page to open. With `VIBEGARDEN_OLD_PACKAGES=1` seven had. The run took 232 s in place of 58 s.
- **An outline can be the whole page.** The largest was 1280 × 4491 px. On a test page, a 40 px banner over twelve unchanged rows outlined all twelve.
- **A new page is dropped.** Where the version before drew nothing, or sent the browser Home, the comparison counts as one that can't be opened.
- **A page still loading counts as the same.** With an answer that took 9 s, both sides were frozen on "Loading", and a real change of words read as no change.

## Part 1: what is missing comes in

### Old packages, by default

A version that ran with other packages gets its own, as [built](2026-12-16-old-packages-design.md), without being asked for. `VIBEGARDEN_OLD_PACKAGES=0` turns it off. What that design promises stays: strictly from the lockfile, no install scripts, outside the app's folder, removed once the index is whole, nothing under 2 GB of free disk.

This reverses its choice to ask first. The person chose it on 16 December 2026, because without it most of a history is empty. The cost is a download from the app's registry and a slower first index, so:

- Versions that run with the packages already here are taken first, then the rest, each newest first. Nothing that opens today waits for an install: one place among the versions running is always kept free of them.
- The README says that it downloads, and how to turn it off.

### A page that is new, or gone

Whether a page existed is read from the routes of each version, never guessed from how it failed to open. The version's files are laid out as for any comparison, with no server started, and `readRoutes` reads them. The list is kept for each version.

- **New:** the route is in the version after and not in the one before. Before isn't opened. Its frame is empty and says "Didn't exist yet".
- **Gone:** the route is in the version before and not in the one after. After's frame says "No longer a page". Today's scan doesn't know such a page, so it is added to the change from the two lists, as a button.
- **The app's first version:** every page in it is new.
- **Can't tell:** where either version's routes were guessed, or were read with another framework, nothing is said of new or gone. The sides say why they didn't open, as now.

A page whose file moved to another address is one page gone and one new. A parameter renamed (`/blog/:id` to `/blog/:slug`) leaves the address as it was, so it is neither. "/" is new only in the app's first version, since every app answers there whether or not its code names it.

A copy of the repository cut short (a shallow clone) has no first version. The commit its history ends at has a parent that isn't there, so nothing is said. A version holding no code yet, only a README, counts as none.

A new page that today's scan doesn't give the change (a route added for a page that was there, a page since removed) is added to it like one that is gone. A page at a pattern that is in no tree today has no address to open, so it isn't listed. A page that only some journeys can open is a button in every journey, and opens in one that can.

### A page still waiting for its data

A request for data that has had no answer when the page is frozen marks that side `partial`, as a failed one does. The comparison is then "unsure" and never "same". A stream that has begun to answer doesn't count as waiting.

## Part 2: what changed on the page

### What is kept of a page

When a page is frozen, in the same turn, its elements are written down beside its HTML: what each is (a button, a title, a landmark), accessible name, own text, place and size, parent, and the styles a person can see (font, colour, background, border, spacing, opacity). A wrapper with no look of its own isn't one, and nor are words, a control or a picture that something solid lies over, which the browser is asked at nine points; below the first screen it can't tell, and the part is kept. A box all of whose parts are covered goes with them, and one fixed to the window isn't cut by what it stands in. They are kept by content like the rest of `compare/`. The store's version goes up, so every page is taken once more.

### Which element is which

The two trees are matched from the top down, each element's children against its counterpart's. Two are the same where they share an id or test id, else the same kind and words, else the same words as another kind (a text that became a link), else the same kind and the closest words and shape, in page order. Two with no word in common are the same only in the same place between their neighbours. One left over is looked for once more on the whole page, by its words, so something that went into another part moved. Where a layout was put round what was there or taken from round it, what is still left over is told by where it stands: a box that became a landmark round the same words, and one of the same kind, words and size close by (an icon button), or that went along with what is matched nearest to it. A frame nobody can see, with no look but the colour it stands on, isn't said to be added or removed. Ties go to the first, so a run never differs from the last.

What matched is compared, and what didn't was added or removed. Something that only sits lower because of what is above it isn't a change. The two pictures have the last word: a style that differs where the element looks the same at its own place is not said.

| Kind | Said as |
|---|---|
| Added, removed | "Button added", "'Trial' removed" |
| Words | "'Start' → 'Try it free'" |
| Size | "Title larger, 18 → 24 px", and the width of a sidebar, which is whatever container stands down one edge of the page and takes less than half of it: "Wider, 200 → 240 px" |
| Colour | "Button colour changed" |
| Space, border, shape | "More space around it", "Corners rounder" |
| Place in a part that stayed where it was | "Moved 12 px left" |
| Order among its neighbours | "Moved up", the fewest that can have moved |
| A text that is now a link or button, or no longer one | "Now a link" |
| More than three styles at once | "Restyled" |
| A picture, canvas or drawing | "Picture changed", from its pixels, each compared at its own place |

A part added or removed whole is said once, not once for everything in it. The same change on several parts of a container is one line ("'Monthly' and 3 more: colour changed", "6 rows added"), and a colour, font, corner or shadow that changed in at least twelve parts of four containers is one line of the page ("Colour changed all over").

### The container

Changes are grouped by the nearest part a person would point at: a landmark, section, form, dialog, list item, or a box with its own background, border or shadow. It is named by its heading, else its label, else what it is ("Form"). A header, footer and sidebar are always named for what they are, so they read the same on every page. A box or list item with neither heading nor label is no container, since "Box" says nothing. It has a quiet outline on both sides, and the changes in it have a strong one: what was removed on Before, what was added on After, the rest on both. A change all over the page, or of the whole page, has its marks only while its line is pointed at.

- The lines stand over the two pages, under the container's name. Pointing at one lights its marks, and a click brings them into view.
- A container shows five lines, then "4 more".
- **Redesigned:** where more than half of what a container had has no counterpart, and something else came, it says that and lists nothing. A long list there would be noise. More of the same part isn't a redesign, and nor are new words in the same places.
- **On many pages:** a container with the same changes on several pages, such as a header, is one line in the card, "Header, on 12 pages". Pages with nothing else to show are folded under it.
- **Differs, but no line says why:** the place is told from the pixels of each element at its own place where nothing that moved or changed is over it, and gets a reason: a style, a painted shape, its place or size, else what the pictures show ("Shape added, 64 × 64 px"). A difference is never hidden for want of a name; only an edge smoothed otherwise, with the same shape, place and colour, is none.

## Part 3: what the app does differently

### What is read

The changed files of both versions are parsed with the TypeScript parser the scan already uses. Only what decides something a person meets is taken:

- limits: a number compared with something, or given to a validator (`.max(10)`)
- a form field's rules: `required`, `min`, `max`, `minLength`, `maxLength`, `pattern`, `accept`
- where a link, button or redirect leads, where the address is written out

A constant counts by its use. `MAX_UPLOAD` counts where something is compared with it, and a cache's age or an animation's length doesn't, nor a number of the screen (its width, how far it is scrolled). Sums of plain numbers are worked out (`10 * 1024 * 1024`).

### Before and after of one rule

Two rules are the same one where the file, the component or function around them and the thing being limited are the same. A constant that was renamed still pairs, since its use did not move. Where more than one could pair, neither is shown, and nor is a rule with no counterpart: one that is new, or gone.

The name comes from the field's label, else from the constant's own name in plain words ("Max upload size" from `MAX_UPLOAD_SIZE`), else from the thing itself ("Password length limit"). It is never made up, so some will read stiffly. A unit is given only where the code has one: in the name (`_MB`), or a size in bytes.

### Which page it is on

A helper shared by many pages changes no page today, since it draws nothing. A rule in one counts for every page that reaches the file, and a rule in the code behind a page for the pages that use it. A rule no page reaches is listed with no page, where it is in the app's own code: a script or a test beside it has none. What reaches a file is told from today's imports, so a page counts though it uses another part of that file.

A change with a rule and nothing to see is listed. Its page opens with both sides and the rule over them, with no outline.

### Evidence

Every rule says "from the code". No browser saw it, so it is never drawn as an outline and never counted as a visible change. A [behaviour example](2026-12-16-behavior-history-design.md) that covers the same change stays the stronger evidence and is shown first.

## Where it goes

| Unit | What it does | Needs |
|---|---|---|
| `src/change-routes.mjs` | A version's pages, and what is new or gone between two | `readRoutes`, a version's files |
| `src/change-elements.mjs` | A page's elements, taken at the freeze | the browser page |
| `src/change-match.mjs` | Two lists of elements → containers and their changes. No browser or files | nothing |
| `src/change-rules.mjs` | Two versions of a file → the rules that changed. No git or browser | TypeScript |
| `src/change-code.mjs` | The changed files of two versions, read out of git, and the pages that reach each | git, the scan |
| `src/change-html.mjs` | Puts them in the index, and says each page's kind | the above |
| `src/viewer/said.js`, with `changes.js` and `change-html.js` | The lines in the card and over the pages, the two kinds of outline | the host's answer |

The host's answer for a page gains `kind` (`new`, `gone`, `changed`, `rule`), `groups` and `rules`. `comparisons` says which pages have one, so the list still holds only what can be opened. Every new string goes into [Words people see](../words.md) first.

## How it is checked

- **Part 1:** on the lab's app at least seven of the eight changes open. Test apps where the missing page was blank, redirected and drew "Not found" each say "New page". A page that fails to open but has its route never does. Data that takes 9 s gives "unsure".
- **Part 2:** the matcher has tests with no browser for each kind in the table. The banner over twelve rows gives one line, "added", and no mark on a row. A header changed on many pages gives one line.
- **Part 3:** tests for each rule read, a renamed constant, and two that can't be told apart. A limit changed in a shared helper shows on the page that uses it. A changed cache age shows nowhere.
- **All:** two indexes from nothing give the same files. The lab's index is timed before and after each part. The viewer is looked at at 1440, 1000 and 390 px.

Each part can be released by itself, in this order.

## Left out

- **What a click does.** Showing it means running steps on both versions, and the garden's browser [never clicks](../../AGENTS.md#rules). Part 3 covers the rules that can be read without it.
- **Phone and tablet widths.** Pages are compared at 1280 px.
- **Data that changes between the two sides.** A live backend that answers differently still shows as changed words. It didn't happen in the lab, whose data stands still. Recording the answers once for both sides is the fix, if real apps need it.
- **A summary written by a model.** It would read better and not be the same twice.
