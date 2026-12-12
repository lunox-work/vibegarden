# Branches in the sky: what the garden couldn't open, and a button to fix it

Status: designed 12 December 2026. Builds on [tree marks](2026-12-12-tree-marks-design.md), which goes in first.

## Why

A page the garden tried and couldn't open looked like any page not tried yet: a bare branch on the tree. On the lab's app the whole Admin branch and Profile sent the Visitor to `/login`, and opening any of them showed the sign-in page in the live frame. Nothing on the tree said these pages had a problem, what it was, or that one sign-in would fix them. The fix was a terminal command named only in Details.

A broken branch tied to the tree by a string, floating above the crown, says at a glance that something there needs a hand, and where it belongs once it's mended. The button to mend it sits on the branch.

## What it does

### What floats

In the open journey, a page the garden **tried and couldn't open**:

- **Couldn't get in**: a sign-in form at its address, or a redirect (`/admin` went to `/login`).
- **Picture failed**: an error, the app's not-found screen, a timeout, a picture that didn't save.

A page not tried yet stays bare on the tree. A page opened but linked from nowhere stays on the tree in leaf without a vein ([tree marks](2026-12-12-tree-marks-design.md)). The sky means one thing: the garden couldn't see this page.

A Visitor page that a signed-in journey opened does not float: a visitor can't see Admin, and someone can, so nothing is wrong. It stays on the tree, bare, and Details says "Visitors are sent to sign in here."

### How it looks

- **One piece per branch.** The highest failed page breaks off with everything under it, as one branch on one string: Admin floats with its five pages, Profile alone. A child that did open goes up with its parent and keeps its leaves.
- **In the sky.** The branch is lifted above the crown, in its own shape and at its own size, bare wood. Its foot is splintered where it snapped.
- **The string** runs from the splinter to the spot on the tree where the branch joined: a thin ink line with a little slack, never red, swaying in the tree's wind ([sway](2026-12-12-sway-design.md)). A small stub of broken wood marks that spot on the tree.
- **Placed over home.** Each branch floats over the place it came from, spaced so labels don't overlap. The camera's fit makes room for the sky.
- **Labels and Details as before.** A floating page's label is muted like any pending page; a click opens it, and Details says "Couldn't get in" or why the picture failed, with its **Next:** line. The Sitemap panel lists the page where it always was.

### Mending it

Hovering a floating branch, or its label, opens a **card** beside it: the page's name, the reason ("Couldn't get in", "Went to /login instead", why the picture failed) and a button. Unlike the hover picture, the card takes the pointer: it stays while the pointer moves onto it. Tab reaches the label, then the button. The same button sits in Details under **Next:**, so a phone, which can't hover, has it too.

| Case | Button | What happens |
|---|---|---|
| Couldn't get in, as Visitor | **Sign in** | A Chrome window opens on this computer, on the page that failed. The person signs in themselves; the session is saved privately in `~/.vibegarden/.sessions/<app>/member.json`, as `vibegarden signin member` does |
| Couldn't get in, as a signed-in user | **Sign in again**, and **Sign in as someone else** with a name (`admin` filled in) | The saved sign-in ran out, or the page needs another account. The same window, saved under that name |
| Picture failed, or went elsewhere | **Try again**, and **Ask an agent** where agents are on | Pictures that branch again now. The agent's request names the page and why it failed |

- **While it waits** the card reads "Sign in in the Chrome window that just opened…" and the string shimmers. Five minutes without a sign-in: "No signed-in local session was detected within five minutes", and the branch stays up.
- **Then everything that failed runs again on its own.** Once a sign-in is saved, the garden pictures again every page of that journey and every floating page in every journey: picture, parts and links, with the usual "Taking pictures of the pages… 3 of 9". **Try again** does the same for its branch.
- **Back on the tree.** A page that now opens is drawn back to its place along its string and comes into leaf. One that still fails stays up, its card giving the new reason. A sign-in started from Visitor switches Who to the journey it saved, so the person watches Admin come into leaf.
- **Where it can't run.** A saved garden file, or a garden in an app builder's preview, has no Chrome window to open: the card gives the command (`vibegarden signin member`) with **Copy**.

### Knowing the person signed in

`vibegarden signin` counted a sign-in only when `/api/auth/get-session` answered with a user. An app that keeps its session in the browser's storage (Supabase, which apps built in Lovable use) never answers there, so it waited five minutes and gave up. Both the command and the button now open the window on the page that failed (Home for the command) and count a sign-in when:

- the window is back on that page with no sign-in form at it, after the app sent it to sign in, or
- the session endpoint answers with a user.

The saved state is then checked once: a browser with it opens the page in the background, and only a page that opens counts. The command without a page to aim for keeps the endpoint check, and also counts the window leaving the sign-in page with new cookies or storage.

## Decisions

- **Tried and failed only.** Floating every pending page would put a first run's whole tree in the sky before a picture is taken.
- **One piece per branch, not a balloon per page.** Admin's six balloons would crowd the sky, and the branch keeps the sitemap's shape.
- **Broken is the engine's.** `applyPictures` sets `page.broken` (`null`, or `{ why: "signin" | "away" | "failed", reason }`), as it sets `reach`, so the summary, a saved file and the live garden agree. The viewer only lifts and draws.
- **Still pending.** A floating page is pending in the data and in words; floating is its look, as leaves are an opened page's. "Pending" stays the one word for a page without a picture.
- **The person signs in, never the garden.** The picture browser still only looks. The sign-in window is the person's own, on the app at localhost, opened only when the garden on this computer asks.
- **A button on the tree.** The leafy tree kept twigs and leaves free of buttons. The card is a page's, like its label: it belongs to the floating page, not to its wood.
- **No red.** The string, splinter and stub are ink and bark; red stays with test results.

## Built from

- `src/pictures.mjs`: `broken` on each page, cleared for a Visitor page another journey opened.
- `src/signin.mjs`: one `openSignin({ app, who, path })` for the command and the host, with the detection above.
- `src/host/core.mjs`: `POST /vibegarden/signin` (`{ who, path }`) and `POST /vibegarden/retry` (`{ role, paths }`), with a token, from this computer only, one sign-in at a time, never in preview; progress on the events stream.
- `src/garden.mjs`: `retakePages(keys)`; after a sign-in, the saved journeys read again and every broken page retaken.
- `src/viewer/sky.js` (new): lifting broken branches into the sky and placing them; `model.js` and the camera's fit making room; `draw-tree.js` the splinter and stub; `sway.js` the string; `mend.js` (new) the card and its buttons, used by `details.js` too.
- AGENTS.md: the rule on a page's two states gains the floating look; the words below.
- `test/fixtures/sample-graph.mjs`: a broken Admin branch and a failed picture.

## Words

Added to the table in AGENTS.md first: **Sign in**, **Sign in again**, **Sign in as someone else**, **Try again**; "Sign in in the Chrome window that just opened…", "Signed in. Taking the pictures again…"; the card's aria label "<page>: couldn't get in" or "<page>: no picture".
