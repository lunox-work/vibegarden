# Only what has loaded

Status: built 16 December 2026, released in 0.6.2.
Since then: a page that looks alike and follows another rule, read from the code, is a button too (`"rule"` in `comparisons`), and a change whose only news is a rule is listed ([named changes](2026-12-16-named-changes-design.md)).
Since then: a version's own packages are installed unless `VIBEGARDEN_OLD_PACKAGES=0`, a page the change added or removed is a button that says so (`"new"`, `"gone"` in `comparisons`), and a page whose data was still on its way counts as "unsure" ([named changes](2026-12-16-named-changes-design.md)).
Since then (17 December 2026): a changed page is a button only once the host has settled it. One it hasn't is a grey shape while `going`, and is left out once the index stops short of it, where it had been a button taken as it was opened. An open page's History follows the same rule: a change on its way is its grey shape, and one with nothing to open (alike, or a version that can't be opened) is its words with no button (`comparedState`, `storyState` in `src/viewer/ready.js`). Opening a page's History has the index take the commits inside merges on that page, on that page alone (`histories`, `pageChanges` in `src/visual-history.mjs`), and `VIBEGARDEN_COMPARE=0` no longer turns the index off.
Since then (18 December 2026): every change is listed, whether or not it has something to open, and the list is never emptied or held back for a comparison. A changed page the host hasn’t looked at is a button, compared as it is opened; one that looks the same is still left out of its card, and one with no before and after is its name with no button, the open card saying why. There are no grey shapes: a page of the tree has its name, node, vein and search result from the first graph and opens while its picture is on its way, and `page.coming`, `changeState`, `changesSoFar` and `COMING_ROWS` are gone. The index, `EARLY` and “What is taken, and when” below are replaced by a comparison made on demand and five made beforehand ([a garden that grows in the open](2026-12-18-incremental-garden-design.md)).
Since then (18 December 2026, later): what this spec did for Changes and a page's History is back, the list fed by a window of the newest 20 changes compared in every journey rather than the whole-history index ([only what has loaded, again](2026-12-18-loaded-again-design.md)).
Since then (20 December 2026): what this record says of the list of changes holds again through [only what has loaded, again](2026-12-18-loaded-again-design.md), in grey rows with the newest three on their way. The tree's grey bars (`coming`, `expect` in `src/garden.mjs`) and `EARLY` stay gone.

A person opening a garden that is still growing could click a change whose before and after wasn't ready, or a page with no picture yet, and land on a page with nothing in it. Now the list and the tree offer only what is in. What is on its way keeps its place as a grey shape, with no words and nothing to click. The newest comes first.

## Changes

- **A change appears with the first of its pages to open.** Its prompt and its card wait until one page has both versions and where they differ. Its other pages are grey shapes after it until theirs are in.
- **From the newest back.** The list ends at the third change still on its way, counted from the newest (`changesSoFar`, `COMING_ROWS` in `src/viewer/ready.js`), so one slow version doesn't hold up those before it.
- **"Loading history…"** stands over the oldest change drawn while older ones are coming. It is in the list, so it is seen only by scrolling to the top. It replaces the count at the head of the list.
- **The list rests at its foot,** the newest. Scrolled up, the change being read stays where it is as older ones come in over it (`keepChangesPlace`). A row that says the same is never drawn again, so what is open in it stays.
- **Only a change with something to show is listed** (`changeState`): a page that looks different, or a behaviour example that comes out otherwise. A question, a change no page shows, one that looks the same everywhere and one that can't be compared leave the list, with nothing said. A change with an example and no such page has a **Behaviour** button.
- **A page that can't be compared is left out of its card.** One of its versions can't be opened here, most often for its packages. With `VIBEGARDEN_OLD_PACKAGES=1` those are installed and compared.
- **A page with nothing to outline has no before and after.** A change counts every page that uses the code it touched, so a header counts them all, though most look the same. Those are left out of the card; the open card says how many there are. Where a page changed for another user alone, its button opens it as that user. A page counts as the same only when all of it was seen: it is compared from top to end (12,000 px at most). One whose data didn't load, or that scrolls inside its own shell, is left out too, as "unsure", and the open card says a change may be missing.
- A page since removed from the app is named in a card that has something else to show, and is no button.
- **One that stopped at a sign-in is a button,** for a signed-in user: its page offers **Sign in**.
- The message under the **Changes** button and its count go by what can be opened.

The picture on the newest change is today's, so it is there only where no newer change may have moved the page, listed or not (`newestOpen`).

The host says which are in: `comparisons` on the stream and in the page, `{ going, pages: { change: { journey: { path: "ready" | "same" | "unsure" | "signin" | "none" } } }, behavior: { going, states: { example: "changed" | "same" | "unavailable" } } }`. `going` is true while more may come. It is null where nothing can be taken beforehand (no browser, the app not answering, another process at the index). Every page is a button then, taken as it is opened, as before.

The index takes first what the list would open: a page the journey on screen doesn't have counts in the first journey that has it.

### What is taken, and when

- **Only what can be compared.** Whether a version can be opened is told from its dev command and lockfiles, read out of git (`src/change-fit.mjs`), before a folder is made or a server started. Where one can't, neither is taken.
- **The newest beside the tree.** With the first picture pass the index takes the newest five changes that have something to show or may have (`EARLY`), in the journey on screen, two versions at a time. One that turns out to have nothing makes room for the next. The rest begin once the tree has its leaves.
- A page at a pattern has no address until a picture brings one. Until the pictures are in it is on its way, not impossible.

In an app whose older history ran with other packages, its comparisons were ruled out in two seconds, where each had been started and had failed. The first change could be opened about half way through the pictures, which took no longer than without it.

## The tree

- **A page waiting for its first picture has its branch and a grey bar** where its name will be. No node, name, vein, search result or address opens it.
- The wood stays, so the tree keeps its shape as pictures come in, and says what it always did: the page is in the code.
- The engine marks such a page `coming` (`expect` in `src/garden.mjs`). The mark goes when its picture is in, or when the pass ends without one. A page that has a picture keeps it while it is taken again.
- **A page that was tried and didn't open is pending, as before,** and says why. Waiting and failing are two things, and gaps never disappear.
- Each journey's pictures are taken Home first, since every way to a page starts there, then the page whose code changed last.
