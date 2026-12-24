# The app's favicon on the trunk

Status: built 15 December 2026, released in 0.6.0.
Since then: the plate follows the center and angle of the bark, and the vein passes behind it. At the fitted zoom and whenever the plate would be narrower than 19 screen pixels, three small glints fade into one another around a warm point in place of the plate. As the zoom changes, the two markers fade out and in one after the other. The metal eases up to its full size as it appears and shrinks gently as it fades. With reduced motion the markers switch instantly and the point stays still.
Since then: with a favicon the carving stays at the fitted zoom too, no smaller than 22 px, with the glints round it, and the favicon takes 62% of its width, with wood round it; the patch takes the bark’s colour toward its edge, with the grain running across it, and the favicon reads as burned in (21 December 2026). On a past day of the time machine, how far back it is ("-8m") is scratched there in the favicon’s place. Where a scroll over the tree goes through its days, a pinch or a ⌘ or Ctrl scroll zooms.
Since then (24 December 2026): at the fitted zoom the favicon is hidden again and the glints alone mark the tag, since the tree can be zoomed to read it; a past day's cut still stays there.
Since then: on a past day it says "8m" with a small "ago" under it, with no minus, cut into a paler, shaved patch. The patch is four fifths of the trunk where it stands, on a tree of any age, so bark shows on both sides, and a favicon is held to the same; a trunk under about 15 px has the number alone. Each stroke is a V-shaped cut that tapers where the knife goes in and out, one wall in the shade and the other lit (`carveAppTag`) (23 December 2026).
Since then: the card and the browser tab's title show the app's own name from its code, where they had shown its folder's, and an icon over 40 KB is copied beside the pictures, where it was passed over ([the name](#the-name), [the icon](#the-icon)).
Since then: pointing at the trunk or the tag sends light up through [the whole app](2026-12-15-names-on-grass-design.md) and says whose eyes it is seen through; the tag's card carries the same words.

Since then: the favicon reads as a carving in a patch of exposed wood. The patch has chipped bark edges and grain running along the trunk, with short scratches in the surrounding bark. It scales with the trunk as the camera zooms. The icon softens to the wood tones, and its pale pixels blend into the grain.

Replace the wooden board by the tree with a small, silver oval fastened to the bark with a rivet above and below the app's favicon. A simple tree symbol takes the icon's place if the app has no usable favicon. The tag sits against the lower trunk with both rivets along its center. Its size follows the width and length of the bark. The route vein stays visible and clickable where it emerges from behind the tag. Page nodes and their labels keep pointer priority.

Click, tap or use the keyboard to open a card beside the tag with the full application name and **First commit**. The card stays in the usable viewport, follows the tag while the tree moves, and closes with its close button, Escape, an outside click or when leaving the tree. It also works in a saved report. A young tree viewed up close has no tag.

The graph carries `firstCommitDate` as the author’s calendar date on the earliest root commit reachable from the repository’s checked-out HEAD. It is the repository date for an app in a monorepo too. Read the date from local Git with the existing Git timeout, without depending on the Changes panel or its history limit. With no complete history or root date, the card shows **Unavailable**.

## The name

`readAppName` (`src/app-name.mjs`) reads it from the app's code, never from the network or a running page, so the same code always gives the same name. The first of these that is a name:

1. What a page calls its app: `application-name`, then `apple-mobile-web-app-title`, then `og:site_name`, in `index.html` (or SvelteKit's `src/app.html`, or `public/index.html`); in Next.js `applicationName`, `appleWebApp.title` and `openGraph.siteName` in the root layout's `metadata`.
2. Its web manifest's `short_name`, then `name`.
3. Its title: of one in parts ("Name - what it does"), the part that is the package's name, else the first. A Next.js title `template` ("%s | Name") goes first, as it holds the name alone. A part over 40 characters is a sentence, not a name.
4. `package.json`'s `name`, without its scope.

With none, the card shows the app's folder. What a starter calls an app before anyone named it ("Vite + React + TS", "Create Next App", `vite_react_shadcn_ts`), a workspace's folder (`web`) and a slot a build fills in (`%VITE_TITLE%`) are no names, at every step. A value the layout takes from another file, or works out, isn't guessed: the next source is asked.

The graph carries it as `title`, beside `name`, which stays the folder's: a person's notes and journey are kept by `name`, and the tree's shape is seeded from it, so a new title in the code moves and loses nothing.

## The icon

`readIcon` (`src/icon.mjs`) reads it from the app's code, never from the network, when the garden reads the code, and the graph carries it as `icon`, so a saved garden shows it too:

1. What `index.html` (or SvelteKit's `src/app.html`, or `public/index.html`) links with `rel="icon"` or `apple-touch-icon`: a drawing first, then the largest picture, an `.ico` last. An address from the site's root is looked for in `public/`, then `static/`, then the app's folder; a data address in the page is taken as it is.
2. Else what Next.js serves or names: `app/icon.*`, then the `icons` in the root layout's `metadata`, then `app/favicon.ico`, which its starter comes with.
3. Else what the usual folders serve by name: `public/favicon.*`, `static/favicon.*`, `public/icon.*`, the apple icons.

Up to 40 KB it is a data address inside the graph. A bigger one, up to 2 MB, is copied into the output folder as `shots/icon-<its content's hash>`, and the graph carries that path, so a snapshot stays small; it is taken only when the same step holds no small one, and the copy goes when the app drops it. A bigger file, one outside the app's folder, or an address on another site is passed over.
