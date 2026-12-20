# Changed pages side by side

Status: built 15 December 2026, released in 0.6.0.
Since then: a page's own button in Changes, and the last change's message, open it in one click, in place of **Open the page**, and it says which change it shows: [See what changed](2026-12-16-see-changes-design.md).

Since then: the whole page is compared, and only a page with something to outline is offered ([2026-12-16](2026-12-16-loaded-only-design.md)).

Since then: comparisons are taken in the background and kept in the output folder, not when they are opened and only while the host runs (2026-12-16; since then compared ahead in a window, [only what has loaded, again](2026-12-18-loaded-again-design.md)).

Since then (17 December 2026): signed-in pages open with a [demo login](2026-12-17-demo-login-design.md#before-and-after-a-change), both sides in the same way, in place of the sign-in hook's stand-in.

Since then (17 December 2026): what changed is told part by part ([named changes](2026-12-16-named-changes-design.md)), which leaves out content that only moved, and is lifted off the page (What is outlined, below).

Since then (18 December 2026): a side whose requests for data failed isn't kept, and is tried again; a signed-in version that needs a copy of the app runs on a database of its own, made from that version's declarations ([D2, D4](2026-12-18-sign-in-that-holds-design.md#d4-before-and-after-behind-a-sign-in)).

**Open the page** in Changes opens the same address in two read-only HTML views, Before and After. Both render at the same viewport size. Outlines on both sides show where pixels differ in the visible viewport. On a narrow screen the panels stack. Ordinary page opens still use the ordinary page viewer.

The local host resolves the selected entry against the history it built. A commit is compared with its first parent. An archived prompt is compared by applying its two file overlays to the same base commit. A shell-only prompt can use the first parent and the commit attributed to it. If an exact starting revision or an archived file is missing, the affected side says why, as it does when the version shows a blank page or a dev server error. The app’s untracked `.env` files are linked into each worktree. A version whose `predev` script stops it is started once more without that script.

The host starts the app versions on loopback from temporary worktrees, then opens them in a guarded browser, in the journey the page was opened from. For a signed-in user it opens the page with a [demo login](2026-12-17-demo-login-design.md) made from that revision's own code, so the page shows as built with none of the person’s data. With `VIBEGARDEN_SKETCH=0` it opens as a visitor. Each side says which. It freezes each rendered document into sandboxed HTML with embedded assets, and compares the visible viewport of the frozen documents. A saved sign-in goes to a historical app only when a version stops without one (next section). The host fixes the viewport, browser clock and comparison thresholds for both sides. The date is the first of the selected change’s month, for both. External data and machine-installed dependencies may still affect what a historical app can render.

## What is outlined

Comparing pixels at the same place outlined everything under a change that altered the page's height. On the lab's app, taking out one button moved the rest by 4 to 8 px and gave seven outlines, one round a whole illustration. The outlines are now those of the parts that changed, matched between the two pages ([which element is which](2026-12-16-named-changes-design.md#which-element-is-which)): something that only sits lower because of what is above it isn't one. The pixels say whether the pages differ at all, and where when no part says why.

Finding moved content by its pixels was built first and replaced the same day. It told a 40 px shift apart on one screen, but on a whole page it took 3 s at 4,491 px and 7 s at 10,000 px, against 0.05 and 0.1 s without (a dense made-up page), for each of hundreds of comparisons.

In the viewer the changes stand in their own colours, ringed, with a glow and a shadow, and a thin veil lies over the rest of both sides (`drawSaid` in `src/viewer/said.js`). The lines are drawn over the window and not in the scaled page, so they are as fine at any size.

## A version that stops at a sign-in

A version stops at a sign-in when it sends the browser to one, to another site's, or (with nobody signed in) to any other page; when it answers 401 or 403; when a sign-in stands at the page's own address; or when it draws nothing with nobody signed in. A visitor sent to sign in is the app as built: the page offers **Open as Member**, the first user who has it.

In a signed-in journey the host then opens both sides again with the sign-in saved for that user, the one the garden's own pictures use, put in place at the version's own port. Both sides, so what differs is the change and not who looks. The browser drops everything but reads, so the session is never renewed there, and each side says “Opened with Member’s sign-in.” With none saved, or one that doesn't get in, the page offers **Sign in** or **Sign in again**: the app's own sign-in over the garden where it can be, else the Chrome window ([sign-in](2026-12-13-sign-in-tape-design.md)).

Every comparison stopped so since the host started is remembered (40 at most). When a sign-in is saved, from the garden, this browser or a terminal, the ones for its user are opened again one at a time, each once for each sign-in. The stream carries how far it is (`compare`: `{ done, total, opened, waiting }`) and the open page shows its own as it comes in. A comparison the person opens meanwhile goes first. A change never opened is opened with it by the index, after those.

A side that failed for a passing reason (the dev server took too long, the browser couldn't finish) offers **Try again**.
