# Vibegarden

**See your web app as a tree: every page a branch, with a picture of it and when its code last changed.**

In your web app's folder:

```sh
npx vibegarden
```

![A Vibegarden tree: the app's pages as branches](docs/images/sample-sitemap.webp)

The tree opens in your browser. It comes from your routes and your git history, with no model involved and nothing changed in your repository.

If your dev server is running, the garden opens at once at `http://localhost:5199/vibegarden/`, before anything is read: the tree draws itself a few seconds later, the latest changes right after it, then a picture of each page. It stays live, updating as you save, until you press Ctrl-C. If your dev server isn't running, Vibegarden reads the code, saves the tree, opens it and exits.

- **Pages are branches.** Click one to open it: while your app runs, the page itself, live, as the user you picked, at desktop, tablet and phone sizes; otherwise its picture.
- **Each page says when it last changed**, and who changed it: Claude Code, Lovable, or whoever committed it. When the code behind a page changes (an API route it calls, a table it reads), the page says that too.
- **Every prompt you typed to Claude Code is listed**, down the left of the tree, saying whether it changed the code: open one for the pages it changed.
- **Point at a part of a page and say what should change.** Vibegarden turns your notes into one request for your coding agent.

> Vibegarden used to draw tests as leaves, replay them, and record every change before and after. That work is set aside while the focus is on an app's history of changes; it is kept whole in [stash/](stash/README.md). `vibegarden test`, `before` and `after` are not commands for now.

Every command, run in your app's folder:

| Command | What it does |
|---|---|
| `vibegarden` | Draw the tree. At a terminal it stays live while your dev server runs |
| `vibegarden signin [who]` | Sign in once; the garden then pictures that user's pages too |
| `vibegarden init` | Put `/vibegarden` in the app's own dev server, with a small bubble on every page that opens it |
| `vibegarden traffic <file>` | Show measured traffic on the garden |

You get, in `~/.vibegarden/<repo>/`:

| File | What it is |
|---|---|
| `index.html` | The tree, as one page that works offline |
| `flow.json` | The graph behind the tree |
| `shots/`, `pictures.json` | The pictures a live garden took of each page |
| `signin/log.jsonl` | Each try a live garden made at getting in as your app's users, and why it didn't work: names and paths only, never a cookie's or token's value. Send it when a sign-in doesn't work |

## Open a live garden

Start your app's dev server, then, in its folder, run `npx vibegarden`. It finds the dev server running from that folder, whatever port it chose (where the machine can't say which process serves a port, the one your Vite config or dev script names, else the usual ones), and keeps the tree live at `http://localhost:5199/vibegarden/`. It prints that address and opens it straight away; the summary below follows in the terminal once the code is read, and the saved files a little after. The garden forwards app pages and development websockets, so the app works through the same address, and follows your dev server if it comes back on another port. `--port` chooses another port, `--no-open` keeps the browser closed, and `--live` keeps the garden running even when no dev server answers (an agent starting it in the background uses this; the garden says when the app is down, once it has missed a few checks, and looks for it again meanwhile). Run from a script, a pipe or CI, `vibegarden` always saves the tree and exits. When your dev server already serves `/vibegarden` (after `vibegarden init`), it opens that garden instead of starting a second one. The first time on a computer, it also gets the browser that takes the pictures ready, in the background (see [the picture browser](#the-picture-browser)); the pictures start once it is.

The page is there at once, saying "Reading the code…", and the tree appears as soon as your routes are read, with every page named and open to a click. Then, while your app runs, the garden opens each page in a browser in the background and takes its picture at desktop size, one journey at a time: Visitor's first, then each signed-in user's, so a sign-in that is slow or fails holds up only its own pages. The tree is the whole sitemap from the start, in bare wood; as each page's picture is taken its branch comes into leaf: a page being pictured shows its leaves in outline, and the footer says how far it has got ("Taking pictures of the pages… 3 of 13", then "Taking pictures of Member’s pages… 3 of 13"). A user whose turn hasn't come says **Waiting its turn**; one whose pictures took too long or kept failing says **Stopped** and why, with **Try again**. A page still bare hasn't been opened yet, or sent the browser somewhere else. A solid coloured line runs through a branch when a person can click their way to that page from where a visit starts, by the links the browser saw. A page in leaf without one opens only by its address. Dashed lines lead to pending pages. Hover a route line to see its source and the pages it leads to on that branch. Click the line to open the source page. Every page ends in a dot at the tip of its branch, with its name beside it: filled once the browser has opened the page, hollow while it is pending, and in its line's colour when a person can click their way there. Hover a page's dot to see its picture. Click it to open the page: while your app runs, that is your app itself, live in a frame (marked **Live**), scrolling and clicking as it does in a browser, laid out at the size you pick, and signed in as the journey whose tree it is, with the sign-in `vibegarden signin` saved. What you do there saves, as it does in your app. Without a running app, the page shows its picture. The picture browser only looks: it clicks nothing and can't save data on this computer. When a page's code changes, its picture is taken again. The pictures stay in the output folder, so a restarted dev server shows them at once.

A page the browser hasn't opened is **pending**, and says why and what to do next: start your dev server, or sign in.

To have `/vibegarden` on the app's own dev server instead:

```sh
npx -y vibegarden@latest init
```

(`-y` skips npx's own question, and `@latest` makes sure an older copy npx kept isn't the one that runs.) It says what it will do, then does it, asking nothing: it installs vibegarden with your package manager (npm, pnpm, yarn or bun) and adds the plugin to `vite.config.*` (also where the config is a function, or keeps its plugins in a list of its own first), or the route to Next.js with the bubble's two lines in the root layout (`app/layout.tsx`), loaded in development only, and in `pages/_document` when the app has a pages folder too. On Next.js it also wraps what `next.config` exports, in development only, so a demo login can open pages your server checks; a build gets your own config as it was. A Vite app with no `vite.config` but its own `index.html` (Vite's vanilla template) gets a `vite.config.js` with just the plugin. It changes `package.json`, the dev config and, on Next.js, the route, the root layout and a pages folder's `_document`, and nothing else, except that an app set up with Vibegarden 0.5.0 has its old note for coding agents and its Claude Code hooks taken out (your own words and hooks stay), since recording each change before and after is set aside for now. Running it is the go-ahead, at a terminal or from a script or an agent alike (`--yes`, which older versions asked for, is still accepted and changes nothing). It never edits a config it can't read safely: it prints the lines to add instead. A copy linked from a checkout (`npm link vibegarden`) stays out of `package.json`. While vibegarden installs, it gets the browser that takes the pictures ready (Playwright, and Chromium when you have no Chrome: about a minute, once per computer), before it changes your dev config, so a dev server that restarts for the change takes pictures at once; if that fails it says why, and the garden has no pictures until `init` is run again. Last, it gives the garden's address on your running dev server (else the port your setup names), and at a terminal opens your app once its dev server serves the garden.

A small Vibegarden bubble then sits in the bottom right corner of every page while the dev server runs: click it for the page count and **Open the garden**. It shows only to you, on your dev server: never in a build, and not in automated browsers. A framework that renders its pages through Vite (SvelteKit, React Router's framework mode) gets it too; Nuxt, and a Next.js app with only a pages folder, run beside a bare `vibegarden`, which puts it on every page it passes on, as it does for any app. On the pages you open, it also tells the garden their address, so a page like `/events/:id` that no link in the garden's own visit reached gets its picture at the event you opened: only the path, never what follows a `?` or `#`, and only on this computer. `init` opens the garden itself where the app has no `index.html` of its own. Turn it off with `vibegarden({ bubble: false })` in `vite.config.*`, or **Hide** it in one tab from its panel. For Next.js App Router, start `next dev --hostname localhost` and open `http://localhost:3000/vibegarden` using the port that Next prints. Next 14 and older get `experimental.serverComponentsExternalPackages`, the name they know, in place of `serverExternalPackages`.

## Signed-in pages

Visitor pages are pictured as they are. For a signed-in user's pages, sign in yourself, once per account, with the dev server running:

```sh
vibegarden signin            # a member
vibegarden signin admin      # another account, by its role name
```

With a garden at your app's own address (after `vibegarden init`), this opens the garden in your own browser. If you are signed in to your app there, that is all: the garden uses that sign-in. If not, your app's own sign-in page shows over the garden; sign in as you usually do and it closes by itself. Otherwise, and always with `--window` or for another account, a separate Chrome window opens on the app. Sign in there; Vibegarden waits up to five minutes for a session, saves it, and the garden then pictures that user's pages too. A page that sends visitors to sign in stays pending on Visitor's tree: that is the app as built, and it is opened on a signed-in user's tree.

A signed-in user's tree that has no sign-in yet, or whose sign-in ran out, has tape on the ground round it, with one **Sign in** button over it for the whole tree. In a live garden at your app's address it shows your app's own sign-in page over the garden, with no new window or tab: the garden types nothing, and takes the sign-in once you are in. A sign-in that leaves your app (Google's, say) can't be shown there, so one button opens it in a tab that closes by itself when you are signed in; **Use a separate window** is the Chrome window, which is also what **Sign in** opens in a garden on its own port and for a second account. In a saved file the tape gives the command. The tape is there as soon as the garden has seen a visitor sent to sign in, even when nothing in the code said the app has accounts, and it goes once the sign-in is saved.

Often there is nothing to press. After `vibegarden init` the garden lives at your app's own address, so when you are signed in to your app in your browser, the garden takes a copy of that sign-in by itself: from the garden's page, or on a Vite app from the bubble on your app's pages, without the garden being open. It checks that the copy opens a page a visitor is kept out of, and pictures the signed-in pages with it. That user's person round the tree comes out from under the padlock, and nothing else is said. The copy is kept as privately as any other sign-in, and is never renewed by the garden: your browser stays the one that renews your session, and the garden follows it. It goes to the first signed-in user. The garden can't tell which account your browser is signed in as, so another account (Admin) asks first: in its view, **Use this browser’s sign-in** stands beside **Sign in**, and the copy is kept for that account only when it opens that account's own pages. A garden on its own port (a bare `vibegarden`) sees your app's cookies, and its storage only when you use your app through the garden's address. Never in a builder's preview. `VIBEGARDEN_BORROW=0` turns it off.

**No sign-in to hand? The garden uses a demo login.** A demo login is a made-up account that exists only for the garden's own browser: your app's real pages draw as if someone were signed in, and no account is created in your app or its backend. The garden builds it from your app's own code, the same way every time, and tries it on your pages first. When your browser's own sign-in doesn't get in, the garden uses a demo login that opened a page with no click, and asks you to **Sign in** only when neither works. Every page it opens says it was opened with one. **Stop using it** turns it off and keeps it off: **Use a demo login** then stands beside **Sign in**. A real sign-in takes its place as soon as you make one. Where your code tells kinds of people apart (a recruiter, a candidate, a client; a seller, a buyer), each is a journey with a demo login of its own, and sees what that person would.

It knows Supabase, Firebase, Clerk, Auth0, Base44, Convex, Appwrite, PocketBase, Better Auth and Auth.js in the browser, and an app's own API with a cookie or a token. Pages your app's own server checks or draws (Next.js, SvelteKit) open too, after `vibegarden init`: your dev server answers the garden's browser, and only that, as the made-up person, for Auth.js, Better Auth, Supabase, Clerk and a sign-in of your app's own (`getCurrentUser`, `useSession` and the like). Your own tabs, the live frame and a build never are.

**Such a page reads the data your app is running on**, so an admin's page can list the rows of the database your dev server uses. The garden then says "over the data your app is running on" in place of "with none of your data", and the pictures stay on your computer. What such a page saves in Postgres (`pg`, `postgres`, Drizzle, Prisma) is rolled back and a save to Supabase is never sent. With another database (MongoDB, MySQL) it is done only when that database is on your computer, and what a page saves as it opens is kept there, as when you open it yourself. Another service the page calls as it is made (an email, say) is called.

Where your dev server can't answer, the button is **Make a demo login**: it runs a private copy of your app for a minute or so, with made-up settings and without your `.env` files, then deletes it. Where only some pages need that, the garden shows the others at once and offers **Open those pages too**. Pages before and after a change open with the demo login as well. A page that needs a real record of that person's still needs **Sign in**. `VIBEGARDEN_SKETCH=0` turns demo logins off.

With more than one journey, the garden opens directly on the last journey you chose if it has pages to show, else on the first that has. The tree grows with its route veins and page nodes ready to use. Switch with the **Person** menu or click a person around the tree to see their pages. **State** appears when that person has several journeys. Switching from an open page keeps it open when the destination journey has that route. A user who needs a sign-in stands greyed out under a padlock. Click them to sign in, and their colour comes back. `guest` is Visitor · Signed out; `member` is Member · Signed in; another account keeps its name (`admin` is Admin · Signed in). An area of the app named for an account (`/admin`, `/staff`, `/moderator`) makes that account a journey before anyone signs in; its pages are on its tree alone, never opened as someone who isn't one. A role config, passed with `--config`, can name them differently (`{ "roles": [{ "name": "newcomer", "user": "New account" }] }`) and add a journey that starts on a record (owner, collaborator); those pages are listed, but not pictured yet.

Click the favicon tag on the trunk to see the app name and the repository's first commit date.

A saved sign-in holds credentials. `signin` keeps it in `~/.vibegarden/.sessions/<repo>/<who>.json`, readable only by you and outside the output folder; the generated files never include it. Delete the file to stop picturing that user's pages. The Chrome window `signin` opens keeps a profile of its own for the app, as privately, in `~/.vibegarden/.sessions/.chrome/<repo>/`, so a sign-in provider (Google, GitHub) is remembered there; the app's own cookies and storage are cleared each time it opens, so what it saves is always the sign-in you make then. `signin` treats a session endpoint answering with a user id as signed in, or, for an app that keeps its session in the browser (Supabase, as Lovable apps do), the window coming back to the app from its sign-in form holding a new session. It uses `/api/auth/get-session` unless you pass `--session-path`, and the address the live garden finds unless you pass `--url` (local addresses only).

A page the garden tried and couldn't open (it got an error, or a signed-in user who gets into the rest was sent to sign in there) breaks off the tree and lies on the ground beside it: a **Stuck page**. Hover it for a card that says why, with the button that mends it: **Sign in again** opens a Chrome window on that page for you to sign in, keeps the sign-in as above, and takes every page that failed again; **Try again** takes its picture again. Once a page opens, its branch rises back onto the tree. A page that opens but that no page links to, often a new feature not in the navigation yet, grows as a sapling by the trunk, a young tree of its own with the pages under it. These are **Helper pages**: pages in your app that you can't click your way to, and that show up only when they're needed, like when someone forgets their password. They stand round the trunk's foot in plots, like with like (sign-in pages together, legal pages together, a path's pages together). Hover a plot to read what it holds. Click it, or a sapling on it, to turn it to the front and grow its saplings into trees with every page a button; a sapling's card's **Ask an agent** asks for a link to it, and once there is one it is planted on the tree.

## When a page last changed

Hovering a page on the tree shows when its code last changed beside its picture ("Changed 5 min ago", by Claude Code, Lovable or whoever committed it, or "Not committed yet"); an open page's **Changes** have that change's words and its commit. The times come from the repository's git history, read when the garden starts; a file only one page uses counts for that page, a shared one for none.

When the code behind a page changes (an API route it calls, a Supabase edge function, a table it reads), a thin vein of warm light runs inside that page's branch for a day, and the hover card says when it changed, under "Code behind it". The page's **Changes** name the route, function or table.

## Changes

See what your agent changed, page by page. When something changes, a message under the **Changes** button says who did it, when, and to which pages ("Lovable · 1 min ago · Edited Home and Super Admin"); click it, or a page's name, to see that page before and after, with what changed outlined.

**Changes** itself, down the left of the tree, reads like a chat under its days, the newest at the foot: the prompts you typed to Claude Code in the app, and under each a button for every page that looks different after it. Commits no prompt made are there too (one built in Lovable, a hand edit), by their subject, under whoever made them. A change is listed once it has something to show: a page that looks different, a page it added or removed, a rule it changed, or a behaviour example that comes out otherwise. Until the garden has compared it, its place is a grey row; one that shows nothing (a dependency bump, a page that looks the same) leaves the list. Your prompts are always there. A page that looks the same before and after is left off its card, and one whose versions can’t be opened here is named without a button, with the reason in the open card. Click a page to see it before and after; click a change's words for its commit, its files and the code behind that changed. A box at the foot takes your next prompt; sending it from the garden is coming soon.

Over the two pages the garden says what changed, in lines: “Button “Later” added”, “Title larger, 18 → 24 px”, “Start” → “Try it free”, each under the part of the page it is in. Click a line to go to it. In Changes a header that changed on twelve pages is one line. The lines come from comparing the two pages, part by part; no model writes them.

Some changes show on no page: an upload limit, a field that is now required, where a link leads. The garden reads those from the code of both revisions and says them as “From the code: Max upload size: 10 MB → 100 MB”, on the pages that use that code. It reads JavaScript and TypeScript, and leaves out what it can’t tell for sure.

A change that adds a database migration (in `supabase/migrations`, `prisma/migrations` or `drizzle`) is said the same way, “From the migrations”: one line for each new statement, such as “Projects: who can read: signed-in people: their own → signed-in people: their own and admins” or “Projects: “name”: optional → required”, with its SQL. Supabase’s lines go on the pages whose code uses that table, function or file bucket. Statements it can’t say are counted as not read, never left out. Nothing asks the database, so a change made in Supabase’s dashboard isn’t seen.

Open a page and **Changes** stays where it is, filtered to that page: when it was created, every prompt and commit that changed it since, the newest at the foot, and **Live**, the page as it is now. Click any change to see the page before and after it, the same view as from the tree. **Timeline**, over the list, shows the same prompts and changes as a timeline, a line or two each. It looks inside merged branches and follows a file that was renamed, so it goes back to the page's first commit.

The local garden opens each changed page at both revisions, works out where they differ and keeps the result, so a comparison opens at once. Once Visitor’s pictures are in, it compares the newest twenty changes by itself, in every journey, opening each revision they need once, with every page any of them wants of it, in a copy of the app that stays running, and twenty more at a time further back while fewer than ten of them have something to show, so a run of dependency bumps never leaves the list empty. In each twenty it takes first those likeliest to show something (a feature, a style change, your own prompt), never starts one that changed only tests, docs or tooling, and compares a user who sees what a visitor sees (no sign-in, no demo login that gets in) only on their own pages; older ones as you scroll back to them, and all of a page’s changes when you open that page. A change whose rules changed is listed as soon as they are read, before its pages are compared. Of a change’s pages it compares the four likeliest first; once one shows something the change is listed, and the rest are compared when you open them. An old version with packages of its own runs on those installed now, or on a set the garden installed for another version, where they are in every range its `package.json` asks for (test, lint and type tools aside) and its change left its packages alone, and its page says “This version’s packages may differ from the ones it ran with.”; otherwise its own are installed, one set at a time while the other revisions are compared, and its revisions are compared once they are in. A comparison has a minute and a half: past that it says “Opening both versions took too long, so the garden stopped.”, with **Try again**. After three revisions in a row that take too long the garden stops comparing ahead, and reading the list further back starts it again; where another garden on the same app already compares, every page is a button, compared when you open it. “Loading history…” stands at the top of the list while older changes are fetched; a history that couldn’t be read says so, with **Try again**.

A page that a change added or removed says **New** or **Removed**, and opens beside an empty frame. That comes from the routes of both revisions, never from how a page failed to open.

A revision that used other packages than those installed now gets its own: when you open such a page, the garden installs them from that revision’s lockfile into the output folder and keeps the newest few sets there for next time (one unused for two weeks goes). Where the lockfile is out of step with its `package.json`, they are installed from `package.json` instead, and the page says “This version’s packages may differ from the ones it ran with.” This downloads from your registry, makes that first open slower and never runs a package’s install scripts; nothing is installed for a change the garden doesn’t compare by itself and you haven’t opened. `VIBEGARDEN_OLD_PACKAGES=0` turns it off, and a page on either side of such a revision then says it has no before and after, unless the change added or removed a page that opens without them. Historical pages open without your sign-in: a signed-in user’s page shows as built, with none of your data. A version that still stops at a sign-in opens with the one the garden has, or offers **Sign in**; once you have, every change that stopped there opens again.

The prompts come from Claude Code's sessions on this computer (`~/.claude/projects/`). Claude Code deletes old sessions after a month, so Vibegarden keeps its own copy of what it uses in the output folder (`changes/`), and the history is built again the same way every time from that copy and git. Prompts never leave your computer, and a builder's preview reads none. `VIBEGARDEN_PROMPTS=0` turns reading them off; the commits are still listed.

### Behaviour before and after

Filter **Changes** by a named behaviour to see the entries that match it. In a local garden, **Behaviour** under an entry shows what the same example did before and after a prompt or commit. **Replay example** runs it again. **Find when this changed** checks the same example on up to twelve Git revisions, with a reason for any version the runner couldn't compare. **Keep this outcome** lets you choose the result to check against on subsequent changes. These results live in the garden's output folder on your machine. Once the pages are ready before and after, the garden runs the examples you configured on every change they match, in the background, so a comparison opens at once.

Opt in with `settings.behavior` in the app's `.vibegarden/tests.json`. The example below expects `api/quote.mjs` to export a `GET(request, { fixture })` that returns a Web `Response` with a JSON `fee` field.

```json
{
  "settings": {
    "behavior": [{
      "id": "delivery-fee",
      "title": "Delivery fee",
      "module": "api/quote.mjs",
      "path": "/api/quote",
      "watch": ["src/delivery"],
      "observe": [{ "title": "Delivery", "pointer": "/fee", "labels": { "0": "Free delivery", "5": "$5 delivery" } }],
      "cases": [{ "id": "basket", "title": "A basket", "query": { "total": 10 }, "fixture": { "fee": 5 } }],
      "vary": { "query": "total", "label": "Basket total", "values": [25, 30, 40] }
    }]
  }
}
```

`watch` names additional app-relative files or folders. `cases` starts with explicit examples and `vary` changes one query field on the first example. The response status is always checked. `observe` selects JSON fields using JSON pointers. Set `source` to `"fixture"` to compare an in-memory field after the handler runs, or `"headers"` to read a response header such as `/location`. A case can supply `body` with a `method` such as `POST`. Use `clock` for a particular UTC instant when the behaviour depends on a date.

The runner uses Node.js 25 or later and executes the trusted checkout's self-contained handler with fixture data, a fixed clock, and network and file writes disabled. Handlers that need a framework runtime or a live database need a fixture-backed adapter. The regular garden and visual history continue to work on earlier supported Node versions. [Behaviour history design](docs/specs/2026-12-16-behavior-history-design.md)

## Point at a part and ask

Open a page in the live garden and press **Edit page** beside the **Desktop**, **Tablet** and **Phone** icons. The app holds still, and Vibegarden reads the parts on screen: what each part is, where it is, and, when the app says so, where it is in the code. To note something further down, turn Edit page off, scroll, and turn it on again. Where the app isn't running, Edit page works the same over the page's picture, whose parts were read when it was taken. Move over the page to see each part named, click one, and write what should change there. **Wider part** picks the part around it, such as the whole card around a button. Add as many notes as you like, on one page or several, at any size.

The notes strip under the address bar turns all of them into one request, numbered in the order you made them, with each part's page, its name, its file and line, and what should change:

- **Copy request** puts it on the clipboard, to paste into Lovable's chat, Bolt, Replit or any coding agent. This works in a saved file and in a builder's preview.
- **Ask an agent**, in a live garden with agent actions on, sends it to Claude Code, Lovable or Replit after the same review as any other request.

Where a part is in the code comes from the app's development build: React 18's development source, React 19's element stacks mapped through the dev server's source maps, `lovable-tagger`, or `data-lov-id` and `data-component-*` attributes. A part that is a whole shared component, such as a `Button` from a UI kit, names the file and line that use it first and the component's own file second, so a change to one button doesn't land on all of them. Other frameworks get each part's kind, name and place on the screen, which an agent can search for. The request says when its pictures were taken, since the code may have moved since. Notes stay in your browser until you clear them.

## Ask an agent from the garden

Start your app's dev server with `VIBEGARDEN_AGENTS=1`. For example, run `VIBEGARDEN_AGENTS=1 npm run dev`, or `VIBEGARDEN_AGENTS=1 npx vibegarden` beside your dev server. For an existing Next.js setup, rerun `vibegarden init` to update a route it generated, then restart the loopback-bound dev server.

Open a page in `/vibegarden`, choose **Ask an agent** over it, and describe the change. **Review request** shows the exact text and destination. Use this on a development checkout you trust.

| Agent | Setup and result |
|---|---|
| Claude Code | Sign in through the installed Claude CLI, then start the dev server from a terminal that can run `claude`. The agent edits the current checkout. **View changes** shows its working-tree diff, which can include edits already in that checkout. |
| Lovable | Connect your Lovable account and enter the existing Lovable project URL or ID. The request runs in that project's chat. The garden shows its response and a diff when Lovable supplies one. |
| Replit | Connect your Replit account and enter the existing editor URL or app ID. Replit Agent accepts the request and the project shows its progress. |
| Bolt | Paste the existing Bolt editor URL. Copy the reviewed request and open the project to send it in Bolt. |

## Let your agent do it

Add the skill, then ask your agent to "show this app as a Vibegarden". It draws the tree first, then offers the live garden and runs the setup above for you. It is also the way in for app builders, where there is no terminal.

| Where you build | How |
|---|---|
| Claude Code | `/plugin install vibegarden --marketplace lunox-work/vibegarden`, or in a terminal: `claude plugin marketplace add lunox-work/vibegarden` then `claude plugin install vibegarden@vibegarden` |
| Codex | **Plugins** → **Add a marketplace** → `lunox-work/vibegarden`, then install Vibegarden |
| Cursor, Gemini CLI and other local agents | `npx skills add lunox-work/vibegarden` |
| Replit | In the project's shell: `npx skills add lunox-work/vibegarden` |
| Lovable | **Account settings** → **Skills** (for you) or **Workspace settings** → **Skills** (for the team) → the menu beside **Add skill** → **Import skills** → **GitHub**: `https://github.com/lunox-work/vibegarden/tree/main/skills/vibegarden`. The whole repository's address doesn't work: Lovable wants the folder that holds `SKILL.md` |
| Bolt | **Skills** → **Add skill** → **From GitHub**: `https://github.com/lunox-work/vibegarden`. Import it again to update |
| Emergent | No skill support yet. Paste into the chat: *Set up Vibegarden in this project by following https://github.com/lunox-work/vibegarden/blob/main/skills/vibegarden/builders.md* |

The skill runs `npx vibegarden` and its other read-only forms without asking. It asks before anything that changes your app.

## In an app builder

Lovable, Bolt and Replit serve the app's preview from their own domains, and the live garden normally answers only on `localhost`. Preview mode lets the builder's preview show it:

```ts
// vite.config.ts
import vibegarden from "vibegarden/vite";
export default defineConfig({ plugins: [react(), vibegarden({ preview: true })] });
```

For Next.js App Router, the route file `app/vibegarden/[[...path]]/route.ts` loads `vibegarden/next/preview` instead of `vibegarden/next`. With a shell, `npx vibegarden init --preview` makes either edit. Without one, the skill's agent makes it ([builders.md](skills/vibegarden/builders.md)).

Preview mode reads only. It answers `GET` from any host, and the one `POST` it takes opens a before and after, which only reads older versions; it never accepts agent requests, never signs in, and its footer says "Anyone with this preview link can see this garden." It still never runs in a build. The garden runs in the builder's sandbox beside the dev server and takes its pictures there, of every page a visitor can open, with the sandbox's own Chromium (Lovable's has one) or one it installs into the sandbox once, never on your computer. **Changes** opens a page before and after the same way, starting the older version in the sandbox. Where the sandbox's home folder has under 1 GB free, the garden keeps its files in the system's temporary folder instead. Pages behind a sign-in stay pending: to picture those, sync the project to a computer and run it there.

## Show measured traffic

Import a version 1 traffic JSON file into the app's garden.

```sh
vibegarden traffic traffic.json
vibegarden traffic traffic.json --preview
```

Open **Traffic** on the local dev garden to show measured links and sources. The Counts panel names the provider, date window and measure. Pass `--app` to select a workspace and `--out` if its live host uses a custom output directory. The explicit `--preview` also writes `traffic.html` for offline review.

The file manifest names the provider, domain, time zone, kind and metric, plus an inclusive start and exclusive end with explicit time offsets. Event files contain timestamped page views with session IDs and an optional event ID, sequence, and recorded entry source. Aggregate files supply page totals, source counts, or measured links.

The live garden loads one snapshot for the selected app. Its cache contains derived route counts and provenance. Traffic describes the whole app and appears alongside the selected journey.

## Options and output

```
Vibegarden: /home/me/.vibegarden/my-app/index.html
Journeys: Visitor · Member: Signed in
```

Progress goes to stderr and the summary to stdout, so piping the summary keeps it clean. Run from a terminal, it opens the tree in your browser; it doesn't when output is piped, in CI, or with `--no-open` or `--json`, unless you pass `--open`. When it goes live, the garden's address is printed first and the browser opens on it at once; the journeys follow once the code is read, and the saved file's line once it is written. A journey nobody is signed in to reads "needs a sign-in", and "Journeys:" is printed again when the pictures end if it reads differently then ("Member: Stopped"):

```
Live garden: http://localhost:5199/vibegarden/
Your app, through the same address: http://localhost:5199 → http://localhost:5173
Stop it with Ctrl-C.
Journeys: Visitor · Member: Signed in
Vibegarden: /home/me/.vibegarden/my-app/index.html
```

| Option | Effect |
|---|---|
| `--open` | Open the tree, even when output is piped (as an agent runs it) |
| `--no-open` | Don't open the tree, even from a terminal |
| `--json` | Print the run as JSON instead of the summary: the tree's path, the journeys, and each page with its name, journey, status and when it last changed. Opens nothing |
| `--live` | Keep the live garden running even when no dev server answers |
| `--port N` | The live garden's port (5199). Where this app's garden already holds it, that one is opened; where another app's garden does, the next free port is used and printed |
| `--out <dir>` | Write somewhere other than `~/.vibegarden/<repo>` (`<repo>-1a2b3c4d` when another project in a folder of the same name had it first) |
| `--app <dir>` | In a monorepo, the app to read. By default, the first workspace with a router (Next.js, React Router, Remix, TanStack, SvelteKit, Nuxt, Astro, Vue Router) |
| `--config <roles.json>` | Journeys beyond the ones found in the code |

The first command that needs a browser on a machine (`vibegarden init`, a bare `vibegarden` at a terminal, else the first `signin`) installs Playwright, and Chromium when there is no Chrome, into `~/.vibegarden/.runtime` (once, about a minute). Pictures are taken headless, so only Chromium's headless shell is fetched, the smaller download; the sign-in window is your own Chrome. A long install says "Still installing…" every ten seconds and is stopped after five minutes. Agent requests to Lovable and Replit install their client the same way. For an app with database migrations, `vibegarden init` installs the SQL reader (PostgreSQL’s own parser, about 2 MB) the same way; a garden in your dev server never installs it itself, and says a change’s migrations couldn’t be read until it is there. An app that has Playwright among its own packages, with vibegarden installed beside it, uses that one instead.

### The picture browser

The browser that takes the pictures runs at 1280 × 800 in UTC, en-US, light colour scheme, with reduced motion. Tablet (768 px) and phone (390 px) are the live frame's: your app laid out at that width in a browser window, not phone emulation, so the page's own breakpoints and code decide the layout. Without a running app, those sizes say to start it.

It can't save data: anything but a GET, HEAD or OPTIONS request to a local address, the app's or its API's on another port, is stopped in the browser. An app with a hosted backend names it in `.vibegarden/tests.json` in the app's folder, so saves there are stopped too:

```json
{ "version": 1, "settings": { "writeHosts": ["abc.supabase.co"], "reads": ["POST /auth/v1/token"], "timezone": "Asia/Jakarta", "locale": "id-ID" } }
```

`writeHosts` lists hosts whose saves are dropped. `reads` lists requests that read through POST and may pass (`"POST /graphql"`, `"/api/**"`, or a Supabase function that only reads: `"POST /rest/v1/rpc/search_items"`), in the garden’s pictures and in before and after. `timezone` and `locale` change the browser's. Vibegarden reads only `settings` from that file and never writes to it.

**Your app can sign in by itself.** Where your app has a sign-in for development only (an address that signs in a test user, or a cookie it takes in development), set it for each user in the same file, and the garden pictures their pages with no one signing in:

```json
{ "version": 1, "settings": { "devSignin": { "member": { "open": "/dev/sign-in?as=member" }, "admin": { "cookie": "dev_user", "value": "admin@example.test" } } } }
```

`open` is a path on your app, opened in the garden's own browser on this machine; `cookie` is set on your app's address. Never a password: the garden fills in no form and makes no account. It is tried after a saved sign-in and kept only when it shows that user more than a visitor sees, and the app doesn't say it is someone else; one that doesn't get in isn't tried again until you change it. Its pages count as seen, like any sign-in's. Only `tests.json` is read for it, never a file an agent wrote.

### Reading the tree

The first screen is the active journey’s sitemap, drawn as a tree. Search is centered above the tree and finds any page by its name or address. Click a page on the tree, or pick it in search, to open its picture. The open page’s title bar shows the journey and gives you a way back to its sitemap. Esc also returns to the tree. The browser’s Back and Forward retrace your steps, each with an address you can share. **Changes** at the top left shows or hides the list, on the tree and on an open page. A pending page says why where its picture would be, then what to do next ("Next: Sign in once with vibegarden signin member: the garden then pictures this journey's pages."); in a live garden that is a **Sign in** button instead of a command, which opens the sign-in window for you. The sun/moon button at the right end of the footer switches to night mode, the same garden after dark; the viewer follows your system setting until you choose, and remembers the choice in this browser.

## Limits

Vibegarden reads framework routes, with a path-string fallback for unknown frameworks; the footer says when pages were guessed. It does not run or write tests, create accounts, record sessions, or prove that every code path is reachable. Pictures are taken by a live garden only, of Visitor pages and of signed-in accounts with a saved sign-in; a page whose address has a parameter (`/projects/:id`) is pictured once a pictured page links to one. Pictures at tablet and phone sizes are Chromium windows, not real devices. Edit page ties parts to code only in development builds that say where each element is written. The picture browser can't save to local addresses or to the hosts in `settings.writeHosts`; a save to any other host still goes through, and nothing reports it yet. [Known issues](docs/known-issues.md) has the rest.

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how to set up and check a change, [SECURITY.md](SECURITY.md) how to report a security problem privately, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) how we treat each other. What changed in each release: [CHANGELOG.md](CHANGELOG.md).

## License

[Apache-2.0](LICENSE), copyright 2026 The Vibegarden authors. You may use, change and redistribute Vibegarden, including the skill on its own and in commercial work. If you redistribute it or build on it, keep the [LICENSE](LICENSE) and [NOTICE](NOTICE) files with your copy and mark the files you changed. The skill folder carries its own copies of both, so they travel with it when it is installed or shared.
