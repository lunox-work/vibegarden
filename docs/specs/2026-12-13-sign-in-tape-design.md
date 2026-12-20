# Sign-in: this browser's, with no click, and tape where one is needed

Status: built 13 December 2026, released in 0.6.0, but for three parts under "Left for later": the tape, a journey's `signin`, a visitor's gated pages on the tree, a gate making the journey; this browser's own sign-in taken with no click, said with a way out, never renewed by the garden; and the app's own sign-in over the garden from the tape's **Sign in**, a tab that closes itself where that can't be shown, the Chrome window behind **Use a separate window**, and `vibegarden signin` through the default browser. Not built: the bubble's part (handing a renewed sign-in over, and the trip in the same tab there and back) and a second account's two buttons. Changes [on the ground](2026-12-12-ground-design.md) (who is asked to sign in, and where), [the live frame](2026-12-12-live-frame-design.md) (a borrowed sign-in is never renewed there), the garden (since replaced by [one tree](2026-12-14-one-tree-design.md)) and [tree marks](2026-12-12-tree-marks-design.md) (one new mark, the tape).

Since then (19 December 2026, [a sign-in that holds](2026-12-18-sign-in-that-holds-design.md#e3-honest-about-a-sign-in-that-ended), E3): a copy of this browser's sign-in goes once the garden's page or the bubble says this browser held one at its last offer and holds none now (`ended`): the person signed out. A signed-in page that only showed a wait counts as no page got into, so a copy whose session the app asked to renew is said to have run out.

Since then (18 December 2026, [a sign-in that holds](2026-12-18-sign-in-that-holds-design.md), D1): this browser's sign-in is read from the sign-in library's IndexedDB too (a database whose name looks like a session's, Firebase's among them), handed over and saved with the rest. A second account's two buttons are built: **Use this browser’s sign-in** first, the person saying whose it is (the first user's copy of the same sign-in then goes, and the first takes it with no click no more until the person says it is theirs), and **Sign in as someone else**, the window.

Since then (18 December 2026, [a garden that grows in the open](2026-12-18-incremental-garden-design.md)): behind the ask the page names stay, and a press on one moves to the ask (`tapeFocus`). The ask is quiet only while that journey's own pages are being pictured; a journey that waits its turn or was stopped says so on its tape, a stopped one with **Try again**.

Since then (18 December 2026, [a sign-in that holds](2026-12-18-sign-in-that-holds-design.md), part A): a copy of this browser's sign-in is kept only where it shows something a visitor wasn't shown, judged by the pictures' own rule; one with nothing that looks like a session is never tried; and one kept from before is judged again as a garden starts, and let go with its pictures where it never held a sign-in.

Since then (14 December 2026): with more than one journey there is no cordon: round the one tree a person every journey of whom needs a sign-in stands greyed out under a padlock, with the ask over it, and a click on them asks; in a journey's own view the ask stands over the tree as here ([one tree](2026-12-14-one-tree-design.md)).

Since then (14 December 2026): the chip that said this browser's sign-in was in use, with **Don’t use it**, is gone. A sign-in taken from this browser is said nowhere on the garden: the tape goes and the pages come into leaf. `signin/drop` stays in the host, with no button on the garden; **Use this browser’s sign-in** still shows on the tape for an app where taking was turned off before. `VIBEGARDEN_BORROW=0` turns taking off.

Since then (14 December 2026, [fewer clicks](2026-12-14-fewer-clicks-design.md)): the bubble on the app's pages hands this browser's sign-in over too, with the token from `status.json`, so a renewed sign-in is followed with only the app's tab open and none is needed to open the garden first. A second account's tape has **Sign in** (the window, which is "as someone else") and **Use this browser’s sign-in**, judged by that account's own pages; once taken, its copy follows the browser's as the first's does. The trip in the same tab through the bubble is still not built.

Since then (14 December 2026): there is no Sitemap panel. The tree is the sitemap, its pages buttons and found by search, and a journey is picked by its tree in the garden and named in the trail of where you are. Behind the tape, search still opens every page.

## Why

A tree without leaves because no one signed in is the most common thing a first garden shows. Three things make it worse than it need be:

- **The ask is scattered.** A signed-in journey with no sign-in is a bare tree that says nothing until a page is opened. A Visitor's gated pages each fall and each carry the same **Sign in** card. Nothing says "this whole tree waits for one thing".
- **The sign-in the person already has is ignored.** After `vibegarden init` the garden is at `/vibegarden` on the app's own address, in the browser where the person is usually signed in to their app. **Sign in** still opens a second Chrome with an empty profile, where Google asks for a password and a second factor again.
- **An app that signs in with Supabase often gets no signed-in journey at all** ([known issues](../known-issues.md)), so there is no tree to sign in to.

## What it does

### The sign-in this browser has, with no click

The garden's page and the app's pages are one origin, so the garden can read what the app keeps for its session there.

- **Handed over on its own.** When a page of the garden loads, and whenever a journey there needs a sign-in, the browser hands the host what the app keeps: the origin's localStorage in the request's body, its cookies in the request itself (so HttpOnly ones too; `seen` names those a script can read, so the rest are saved as HttpOnly). `POST /vibegarden/signin/take` `{ storage, seen }`, with the page's token, a JSON body and the garden's own Origin, on loopback only. The host decides whose it is and what it is judged by; the page names neither.
- **Only one that gets in counts.** The host builds a saved sign-in from it under the app's own origin and checks it as **Sign in** does today (`opensWith`): a browser with it must open one of up to four pages a visitor is stopped at. Until a visitor has been stopped somewhere there is nothing to judge by, and nothing is taken. One that doesn't get in is thrown away, nothing is said, and the same is not tried twice.
- **For the first signed-in user.** The browser's sign-in goes to the first account in the journeys' order (Member), when it has no sign-in or already holds a copy. A sign-in the person made in a window of its own is theirs and nothing is taken over it; the other accounts (Admin) always ask, since the garden can't tell whose account the browser holds.
- **Said once, with a way out.** A chip at the foot of the stage, in the garden's view and in that user's tree: "Using this browser’s sign-in for Member’s pages." with **Don’t use it**, which removes the saved copy and stops the garden taking it for this app (a mark beside the saved sign-ins). The tape is then back, and inside that tree it has **Use this browser’s sign-in** under **Sign in**, which turns taking on again. `VIBEGARDEN_BORROW=0` turns it off everywhere.
- **Kept in step, never renewed by the garden.** The browser is where the sign-in lives and renews. While a page of the garden is open, a change to the app's storage in any tab of the origin is handed over at once (the `storage` event), and its cookies when the tab is shown again. The picture browser, the check and the live frame drop a request that would renew a borrowed sign-in (a `refresh_token` grant, in the address or the body) and the frame doesn't write it back, so the person's own session is never rotated from under them. A copy that ran out while no page was open: the tape says "Member’s sign-in ran out.", the garden opens the app out of sight at its own address for nine seconds (a sandboxed frame), the app renews its own session, and the new copy follows.
- **Not everywhere.** A builder's preview never takes a sign-in. A sign-in kept only in IndexedDB (Firebase) isn't read: it asks, as below. A garden on its own port (a bare `vibegarden`) sees the app's cookies, which cross ports, and storage only when the person uses the app through the garden's address.

### The tape: a journey that needs a sign-in

When no click-free sign-in is there, the whole tree says so, once.

- **When.** Each signed-in user's journey carries `signin`: `"ok"`, `"none"` (no sign-in saved) or `"out"` (a saved one no longer gets in: a page it opened before is now stopped at sign-in, or on its first pass it opened nothing Visitor couldn't). `"none"` and `"out"` are taped. A state of a user (Owner, Collaborator) isn't taped: the garden doesn't picture those journeys yet, so a sign-in there would promise pictures it can't give. "Opened before" outlives a retake: a picture stopped at sign-in on a page the journey opened once is kept with `opened: true`.
- **The look.** Ochre tape with ink stripes, strung on four stakes round the foot of the tree, inside its fences, in the garden and inside the tree alike, with **Sign in** over the tree. *Since 13 December: the two printed bands across the crown, with the button where they crossed, are gone at the person's word; the tape is on the ground alone.* The tree behind is as the data has it: bare where nothing was pictured, in leaf where older pictures stand.
- **One button for the tree.** **Sign in** sits on the tape in both views, so it is one click from the garden. Two cases leave the garden's view with the tape on the ground alone, and the ask inside the tree: a saved file, whose command and **Copy** don't fit a small tree, and a garden so small (a phone's) that a button would cover a tree's sign. Behind the tape the canvas takes no pointer; the Sitemap panel still opens every page, and a pending page's frame has the same button.
- **Judged by a few pages.** A page's own **Sign in again** counts a sign-in once that page opens with it. A whole journey has no one page: the window opens on a page a visitor is stopped at, and the sign-in counts once any of up to four such pages opens (`tapeAims`, `paths` to `mend/signin`), since any one may send a signed-in user on elsewhere.
- **Seen when it arrives.** When a second journey joins a live garden (the first gate seen), the view goes out to the whole garden, unless the person has a page selected or has moved the camera.
- **No fallen branches for want of a sign-in.** In a taped journey, pages stopped at sign-in stay on the tree, pending. A page falls only for its own trouble: an error, or an account that gets into the rest and not into it.
- **Visitor's tree is as built.** A page that sends a visitor to sign in is the app working: it stays on Visitor's tree, a bare branch, "Couldn’t get in", "Visitors are sent to sign in here. Choose a signed-in user under Who to see it." It no longer falls and has no card.
- **A gate makes the journey.** A Visitor page stopped at sign-in is evidence of a signed-in user: with no account journey in the graph, Member joins it, taped.

### Signing in from the tape

One click on **Sign in**, then the least the app allows, tried in this order:

1. **This browser's sign-in**, when taking it was turned off or it belongs to another journey already. A second account's tape has two buttons: **Use this browser's sign-in** and **Sign in as someone else**. *Built for the first signed-in user: **Use this browser’s sign-in** under its **Sign in** once taking was turned off. A second account's tape has **Sign in** alone, which opens the window.*
2. **A sheet in the garden.** The app's own sign-in page, at its own address, in a frame over the taped tree. The person signs in as they usually do; the garden sees the sheet back on the app with no sign-in form and a changed session, takes it, closes the sheet, and the pictures start. No window, no tab. *Built (`src/viewer/sheet.js`): the frame opens on a page a visitor is stopped at, so the app itself sends it to its sign-in and back; back on the app with no password field, what the browser holds is offered as in step 2, asked for by the person (`use`), and the sheet closes when it gets in. Only for the journey this browser's sign-in goes to, in a garden that can take one.*
3. **The same tab, there and back.** When the sign-in page has nothing to type in, the sheet leaves the app (Google refuses a frame) or the page won't show in one: the tab goes to the app's sign-in page. The bubble, seeing a sign-in was asked for, shows "Sign in, and you’ll be back in the garden." with **Back to the garden**, and returns the tab by itself once the app is signed in. Where the app's pages have no bubble (Next.js, a garden on its own port), a tab opens instead and closes itself. *Built as the tab everywhere, behind one more click: a frame the garden can't read says "This sign-in can’t be shown here." with **Sign in in a new tab**, since a tab opened without a click is a pop-up the browser stops. The trip in the same tab through the bubble is left for later.*
4. **A separate window.** **Use a separate window**, quiet under the sheet, is today's Chrome window. It is the way for a second account, for IndexedDB, and for an app whose provider refuses the address.

`vibegarden signin` opens the default browser on the garden, which does the same from step 1 without a click; with no garden at the app's address, or with `--window`, the Chrome window as today. *Built: the garden's `status.json` names the journey whose sign-in it can take (`signin`); the command opens `/vibegarden/#signin=<who>` and ends. There the garden first offers what the browser holds, and shows the app's sign-in only when that doesn't get in. Another account, a garden on its own port with no cookies of the app, a preview: the window.* A saved file and a builder's preview show the tape with the command and **Copy**.

## Words people see

Rows for the table in `AGENTS.md`, added when built:

| In the data | Shown as |
|---|---|
| a taped journey (`signin` none, out) | **Sign in**; under it "Member’s pages need a sign-in." or "Member’s sign-in ran out."; after **Don’t use it**: **Use this browser’s sign-in**, "This browser’s sign-in doesn’t open Member’s pages."; a second account (step 3): **Use this browser's sign-in**, **Sign in as someone else**; aria label "Member · Signed in: needs a sign-in" |
| a borrowed sign-in | "Using this browser’s sign-in for Member’s pages.", **Don’t use it** |
| the sign-in sheet | "Sign in to see Member’s pages", "This is your app, live: sign in as you usually do.", **Use a separate window**, × "Close sign-in"; "This sign-in can’t be shown here.", **Sign in in a new tab**, "Sign in in the tab that just opened…" |
| the bubble during a sign-in (not built) | "Sign in, and you’ll be back in the garden.", **Back to the garden** |
| `vibegarden signin` | "Opened the garden in your browser to sign in." |

The words "tape", "borrowed", "cordon", "sheet" and "frame" are not shown.

## Rules that change

- **The tree draws pages and nothing else**, and the garden draws **only fences and trails** between trees: each gains "and tape round a journey that needs a sign-in, which means that and nothing else".
- Tape is ochre and ink, never green or red, and never drawn for anything but a missing sign-in.
- **The person signs in, never the garden** holds: the garden copies a session the person made, and types nothing.

## Decisions

- **No click first, the tape second** (decided 13 December). Where this browser already holds the sign-in, asking for a click adds nothing the person would refuse; the chip says what was done and undoes it.
- **The browser renews, the garden copies.** Two clients renewing one Supabase session can end it for both. One owner of the session, and copies that only read, can't.
- **At the app's own address, not the journey's host.** The frame's `member.localhost` keeps journeys apart, but a provider's redirect and the person's existing sign-in are both tied to the app's address. The first signed-in user lives there; a second account still gets its own window.
- **One ask per journey.** A cause that is the journey's is drawn on the journey. Fallen branches keep meaning "this page has its own trouble".
- **The engine decides, the viewer draws.** `signin` is set on the role beside `broken` and `reach`, so the summary, a saved file and the live garden agree.

## Left for later

- **The bubble hands nothing over yet.** An open garden page hears the app's storage change itself, and a closed one takes the sign-in when it opens, so the first run needs no bubble. What is lost: with only the app's tab open, a renewed sign-in isn't followed, and pages changed after the copy ran out are stopped at sign-in until a garden page opens and mends it ([known issues](../known-issues.md)).
- **The same tab, there and back.** A sign-in that can't be shown over the garden opens in a tab that closes itself, after one more click. The bubble's "Sign in, and you’ll be back in the garden." on the app's pages, which would save the tab on a Vite app, isn't built.
- **A second account's two buttons** (**Use this browser's sign-in**, **Sign in as someone else**). Another account's tape has **Sign in** alone, which opens the Chrome window: the garden can't tell whose account the browser holds, and takes it for the first signed-in user only.
- **`vibegarden signin` ends once the garden is open.** It doesn't wait to say "Signed in"; the garden says it. `--window` waits as before.

## Checks before building

- On the lab's app: that a picture browser holding a copied session, with renewals dropped, opens signed-in pages for the life of the access token, and that the person's own session survives a day of both. *13 December: not run on the lab, which held a sign-in made in its own window (left alone). In its place: the single-page app of `test/apps/` (a session in storage, the garden in the app) and the small app of `test/e2e.test.mjs` (an HttpOnly cookie, through the proxy) are pictured from a copied session with no click, and `test/signin.test.mjs` shows no renewal leaving the check or the frame. The day beside a real session is still owed.*
- That the app's sign-in page shows in a frame at its own address on the five apps in `test/apps/`, and what each does when it doesn't. *13 December: run where it differs. A cookie session behind a server redirect, through the proxy (`test/e2e.test.mjs`), and a session in storage with a client-side redirect, the garden in the app (`test/apps/`, the single-page app): both sign in over the garden with no window and no tab. A page that leaves the origin or can't be read is the "can’t be shown here" state (`test/render.test.mjs`). None of the five apps refuses a frame, and no real provider's page was tried.*

## Build order

1. `signin` on the role, the tape in both views, Visitor's gated pages back on the tree, a gate making the journey. The button opens today's window.
2. The sign-in this browser has: `take`, the check, the chip, keeping in step, no renewals in the picture browser and the frame.
3. The sheet, the same tab there and back, the tab that closes itself, and `vibegarden signin` through the default browser.

## Tests

- `test/pictures.test.mjs`, `test/graph.test.mjs`: `signin` none, out and ok; a gate adds Member; a Visitor's gated page isn't broken.
- `test/render.test.mjs` and the sample fixtures: a taped tree in the garden and alone, its button, no pointer behind it, the chip.
- `test/e2e.test.mjs` and `test/apps/`: a session in a cookie and one in storage taken with no click; a refused copy leaves the tape; the sheet on a password form, for both kinds of session. `test/render.test.mjs`: the sheet's words, a sign-in that leaves the app and its tab. `test/signin.test.mjs`: the command through the default browser, and the window with `--window`.
- `test/hosts.test.mjs`: `signin/take` and `drop`, what is refused, checked, saved and said. `test/signin.test.mjs`, `test/frame.test.mjs`: no renewal from a browser or a frame holding a copy.
