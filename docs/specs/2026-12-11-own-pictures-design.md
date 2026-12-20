# The live garden takes its own pictures

Status: built 11 December 2026, released in 0.6.0.

Since then (12 December 2026): the test run and its crawl were set aside ([the stash](../../stash/README.md)), so these are the garden's only pictures: nothing from a last run is carried under them (`carryBrowser` is stashed), and a bare `vibegarden` keeps the pictures a live garden took. What a screen showed is read by `src/screen.mjs`, and the writes guard is `src/guard.mjs`. Also on 2026-12-12, an open page shows the live app in a frame over its picture while the app runs ([live frame](2026-12-12-live-frame-design.md)); the pictures stay for the tree's hover, a stopped app and saved files, and are taken at desktop only ([desktop pictures](2026-12-12-desktop-pictures-design.md)).

Since then: "The rest come on the next change or restart" no longer holds. A pass still takes at most 60 pages a journey, and another follows at once while any page with an address is left untaken since the last change, so an app with more pages is pictured whole without an edit (2026-12-17).

## Why

A newcomer's garden had no pictures. `init`, a bare `vibegarden` and the live garden read only the code, so every page was pending, "Found in the code, never opened", and clicking one showed an empty frame. Pictures came only from `vibegarden test`, which also runs every test: slow, and nothing a newcomer knows to run.

## What it does

The tree is drawn from the code first, as fast as before. Then, while the app's dev server answers, a browser in the background opens each page once and saves its picture, and each picture goes into the tree the moment it is taken. The footer says "Taking pictures of the pages… 3 of 13", then "Taking pictures at tablet and phone sizes… 3 of 7", and the line goes once it is done. A page with a picture is opened in the browser: solid wood, a picture on hover, its picture when clicked, **Desktop**, **Tablet** and **Phone**, and **Edit page** on its parts.

## Decisions

- **Only looking.** Each page is opened, waited on (load, a short network-idle wait) and pictured. Nothing is clicked. The tests' writes guard drops anything that would save, such as a visit beacon.
- **Whose pages.** Visitor pages, plus the pages of each account journey with a saved sign-in. Context journeys (owner, collaborator) need a record and verification text, so they wait for a test run.
- **Pattern pages** (`/projects/:id`) are opened at the first address a pictured page links to, or the address an earlier picture or run used. With neither, they stay pending, and they don't count in the progress line.
- **Honest, like the crawl.** A sign-in gate makes the page blocked ("Sign-in gate"). The app's not-found screen or an HTTP error leaves it pending, with the reason. A page that sends the browser elsewhere is a redirect ("Redirects to /auth"), with no picture, as in a run.
- **When.** Once the tree is drawn, and one second after each code change: a page is pictured again when it has no picture, or when its own code, or the code behind it, changed after its picture was taken (`lastChange`, `behind`, from git and file times). A change to a component every page shares retakes none; the next test run, or a page's own change, does.
- **Kept.** What each page showed is in `<out>/pictures.json`, so a restarted dev server shows the pictures at once and retakes only stale ones. Pictures are `shots/live-<journey>-<hash>-<stamp>-<size>.png`; a replaced picture's files are deleted. A test run's own picture of a page wins until the page's picture is newer.
- **Never installs anything.** The browser is the one `init` got ready. Without Playwright or a browser, there are no pictures for that session, and nothing is said.
- **Local only.** Only an address on this machine: the Vite dev server's own port once it listens, the proxy's target, or for Next.js the address its first garden request came in on. Never in a builder's preview. `VIBEGARDEN_PICTURES=0` turns it off; Vibegarden's own tests use it.
- **Bounded.** At most 60 pages a pass. The rest come on the next change or restart.

## Later

- Retake every page after a change to shared code, throttled.
- Context journeys, once a test run has seen their records.
