---
name: vibegarden
description: Use when asked to see a web app's pages as a tree, explore its routes, draw its sitemap or user flow from code, see when each page last changed, or set up Vibegarden (/vibegarden) in a project, on a computer or in an app builder (Lovable, Bolt, Replit). Opens a live garden at /vibegarden or makes a static map. Not for a published site or a production database.
argument-hint: "[app-folder]"
allowed-tools:
  - Bash(npx vibegarden)
  - Bash(npx vibegarden --open)
  - Bash(npx vibegarden --no-open)
  - Bash(npx vibegarden --json)
  - Bash(npx vibegarden --live --open)
  - Bash(npx vibegarden --live --no-open)
  - Bash(npx vibegarden --help)
  - Bash(npx vibegarden --version)
  - Bash(npx -y vibegarden@latest init --once)
---

# Vibegarden

Vibegarden draws a web app's pages as the branches of a tree. The tree comes from the framework's routes, with no model and nothing run. Each page says when its code last changed, and when the code behind it changed, read from git. A list down the left, **Changes**, starts with five changes from the app's history: the latest, the first one that touched a page, and three evenly spaced between them. Those five stay, and each change made after that is added to them. Once they are ready, a row between two of them says how many changes stand there (**12 changes between**): the person clicks it, then one of them, to have that one built too, a minute or more each. Each is a prompt typed to Claude Code in the app (from its sessions on this computer, never sent anywhere; `VIBEGARDEN_PROMPTS=0` turns that off), a commit no prompt made, or **Not committed yet**: the saved edits no prompt explains (a hand edit, another agent, a sync), with the pages it changed. An edit is listed as soon as it is saved: a prompt's own through Claude Code's edit tools, or the shell where `init`'s hook is in place. In a local live garden, clicking its date shows the tree as that change left the app, and **Live** goes back; clicking its card opens every page it changed before and after; an open page's own list has those of these changes with something to show on it. The garden says for each what it has to show: a page that looks different, a rule read from the code that changed (a limit, a form field's rules, where a link leads; said as “from the code”), what a change's database migrations do (a policy, a required column, a check's limit; said as “from the migrations”, read with PostgreSQL's own parser that `vibegarden init` installs), or a behaviour example that comes out otherwise. It also shows what the coding agent itself wrote of a change, under **From your agent’s note**: `vibegarden init` leaves a marked note in `AGENTS.md` (and `CLAUDE.md`) that asks for one small file with each change, in the app's `.vibegarden/changes/`, and before it one with what the person asked for, in `.vibegarden/asked/`, which git ignores and is never committed. Changes holds each thing asked for against what it found, under **As your agent understood it**. Where you find that note in an app you change, follow it. A line whose code the change doesn't hold is left out, and `"changes": "deterministic"` in the app's `.vibegarden/tests.json` `settings` goes by the code alone. A page a change added or removed says **New** or **Removed**, from the routes of both revisions. A revision that used other packages than those installed now has its own installed from its lockfile into the output folder when the person opens one of its pages, or as the garden makes one of the five ready by itself: a download from the app's registry, with no install scripts run (`VIBEGARDEN_OLD_PACKAGES=0` turns that off, and such a page then has no before and after). Where its change left its packages alone and those installed now, or a set installed for another revision, are in every range its `package.json` asks for (test, lint and type tools aside), it runs on those instead, and its page says its packages may differ from the ones it ran with. In a local live garden, a change's card in Changes opens before and after HTML when both revisions can run, outlines what differs and says it in lines (“Title larger, 18 → 24 px”); the garden compares the latest change by itself in every journey while it takes the tree's pictures, then makes the other four ready one after another, each with its tree and its before and after, and compares nothing else until the person opens it; a change not ready yet says **Building**, and clicking it puts it next; a comparison that takes over a minute and a half says it took too long and offers **Try again**. A live garden also takes a picture of each page while the app runs.

## Where you are

- **A checkout with a terminal** (Claude Code, Codex, Cursor and the like): follow the sections below. Run every command as `npx vibegarden …` from the web app's folder (the one with its `package.json`): it uses the app's own copy when one is installed and fetches the package otherwise. The commands below say `vibegarden` for short.
- **An app builder** (Lovable, Bolt, Replit, Emergent), or you can't run commands: follow [builders.md](builders.md) instead. A builder's preview is served from its own domain, which the setup below refuses.

## First tree

Do all of this without asking. Steps 1 and 2 change nothing in the repository; step 3 sets the app up, once.

1. Run `npx vibegarden --open`. It reads the routes and the git history, writes the tree to `~/.vibegarden/<repo>/`, opens it in the user's browser, prints a summary and exits, in a few seconds (longer in a repository with a long history). Run from your shell it never stays running and never edits the app: only a person's terminal keeps it live, and there the first run in an app sets it up as step 3 does (`--no-init` leaves the app as it is). In a monorepo add `--app <dir>`. Use `--no-open` when the user doesn't want a window or can't see this machine's screen. If `/vibegarden` is already set up in the app, open that page instead.
2. Report the tree's path and the journeys from the summary, and how many pages were found from `--json` (see Report). A "Setting not used" line names a value in the app's `.vibegarden` settings that was left out: pass it on.
3. Set the app up, unless the user said not to change it: `npx -y vibegarden@latest init --once`. It puts a live garden in the app's own dev server: the same tree at `/vibegarden`, updating as they save, with a picture of each page. With `--once` it does nothing where init has run before, so an app whose user took Vibegarden out stays without it: don't run a plain `init` then unless they ask.
4. Tell the user what it changed: every file on its `Files changed:` line, and the address it printed. If it printed lines to add by hand, pass them on. If the user doesn't want the edits, undo only what init wrote.
   - **What init does:** it installs vibegarden with the app's package manager, asking nothing, and adds the Vite plugin, or the Next route with the bubble's two lines in the root layout and a development-only wrapper round `next.config`'s export (`@latest` so an older copy npx kept isn't the one that runs). It also installs the browser that takes the pictures, once, while vibegarden installs (about a minute on a machine that has never had it). It changes `package.json`, the lockfile, the dev config and `.claude/settings.json` (and on Next the route, the root layout and a pages folder's `_document`). `.claude/settings.json` gets two Claude Code hooks. One ends a turn that changed a page or something behind it with a line to the user that links to it on the tree; it says nothing to you and asks nothing of you. The other hands an open session what the user sends from the garden. `--no-hook` leaves both out. On Nuxt, `init` changes nothing and points at a bare `npx vibegarden`. It also puts a small bubble on every page of the dev server that opens the garden, and tells the garden the path of each page the person opens, so a page like `/events/:id` gets a picture; a bare `npx vibegarden` puts the bubble on every page it passes on too. At a terminal it opens the running app, or the garden where there is no bubble; `--no-open` keeps it closed.
   - **Without edits to the app** (the user doesn't want them, or `init` can't set the app up): start `npx vibegarden --live --open` in the background, beside the running dev server. It finds the dev server running from the app's folder on whatever port it chose (else the port the Vite config or dev script names, or the usual ones), prints `Live garden: http://localhost:5199/vibegarden/`, opens that page at once, before it has read anything, and runs until stopped. The page draws the tree a few seconds later, then takes the pictures and compares the latest change side by side, then makes the four older changes ready; the `Vibegarden:` and `Journeys:` lines of the summary are printed after the garden's address, once the code is read, so wait for them before you report. If the dev server stops, the garden says so and finds it again when it is back, on another port too. The first time on a machine it gets the picture browser ready in the background. When the dev server already serves `/vibegarden`, it opens that page and exits. Or tell the user to run `npx vibegarden --no-init` in their own terminal: there it stays live by itself.

## Pictures and signed-in pages

A live garden opens each page in a background browser and takes its picture at desktop size, while the app answers on this computer; an open page then shows the running app itself, at desktop, tablet and phone widths. It only looks: it clicks nothing, and it can't save data to a local address. (Steps left in a change's note are played apart from this, in copies of the app's two versions.) You don't run anything for this. It pictures one journey at a time, Visitor's first, so a sign-in that is slow or fails holds up only its own pages. A user whose turn hasn't come says **Waiting its turn**; one whose pictures took too long or kept failing says **Stopped** with the reason and **Try again**: pass the reason on.


The garden opens on the active journey with its route veins and page nodes visible as the tree grows. Hover a route line to see its source and the pages it leads to on that branch, and click the line to open the source page. Choose a person around the tree to switch users, or, past a phone's width, the app menu at the top left (**See the app as**); on a phone, use **Person**, and **State** when that person has several journeys. Click the favicon tag on the trunk for the app name and the repository's first commit date.

- Visitor pages are pictured as they are. A signed-in user's pages are pictured once the user has signed in: run `vibegarden signin` (a member) or `vibegarden signin <role>` (another account, such as `admin`) and ask them to sign in in the browser it opens: their own browser on the garden, where the app's sign-in page shows over it (nothing to do when they are already signed in to the app there), or a separate Chrome window when the garden isn't at the app's own address, with `--window`, and for another account. The window waits for a valid local session; either way the sign-in is saved privately, outside the output folder. In a live garden a signed-in user with no sign-in that gets in stands greyed out under a padlock round the tree, with one **Sign in** button over it, and the person can do the same from that button or by clicking them. A live garden at the app's own address takes a copy of the sign-in the user's browser already holds for the app by itself, with no words, from the garden's page or (on Vite) from the bubble on the app's pages, for the first signed-in user; another account's view offers **Use this browser’s sign-in**; `VIBEGARDEN_BORROW=0` turns that off. Where the browser's own sign-in doesn't get in, the garden uses a demo login with no click: a made-up account, built from the app's code, that exists only for the garden's own browser. It is used only once it was seen to open a page, one for each kind of user the code tells apart, and the **Sign in** ask shows only when it opened none. **Stop using it** keeps it off, and **Use a demo login** then stands beside **Sign in**. After `vibegarden init` the app's dev server answers for it too, so pages checked on the server open (Auth.js, Better Auth, Supabase, Clerk, or the app's own `useSession` or `getCurrentUser`); those show what the development database holds, and the garden says so. Other pages show none of the user's data. Where the dev server can't answer, **Make a demo login** runs a private copy of the app for a minute first, and **Open those pages too** does so for the pages that alone need it. Those pages stay pending, and a demo login is never evidence that a real user can open a page (`VIBEGARDEN_SKETCH=0` turns it off). Pages in an area named for an account (`/admin`) are in that account's journey alone, and pictured once it signs in. Never inspect or print the saved state. Do not create accounts or bypass auth.
- An app with a hosted backend (Supabase and the like) should name its host, so the picture browser can't save there either. In `<app>/.vibegarden/tests.json`, and only with the user's agreement since the file is theirs:

  ```json
  { "version": 1, "settings": { "writeHosts": ["abc.supabase.co"], "reads": ["POST /auth/v1/token"] } }
  ```

  `writeHosts` lists hosts whose saves are dropped; `reads` lists requests that read through POST and may pass; `timezone` and `locale` set the browser's (UTC and en-US otherwise). Ask the user which host their app saves to. Don't open the app's environment files for it: they hold secrets.
- `devSignin` in the same file lets the app sign a user in by itself, with no person: `{ "member": { "open": "/dev/sign-in?as=member" } }` (a path of the app's that signs in a test user in development only) or `{ "admin": { "cookie": "dev_user", "value": "admin@example.test" } }`. The garden reads it from `tests.json` alone. Set one, or add a development-only route for it, only when the user asks; never put a real password or a real person's account in it.
- A journey that starts on a record (owner, collaborator) needs a role config outside the repository; see Role config. The garden lists its pages, but pictures only Visitor and signed-in accounts for now, so those pages stay pending: say so.

## Report

The CLI's summary is the report's skeleton:

```
Vibegarden: <out>/index.html
Journeys: Visitor · Member: Signed in, Owner
```

A run that goes live prints `Live garden: <address>` first, with the app's address and how to stop it; `Journeys:` follows once the code is read and `Vibegarden:` once the file is saved. A journey nobody is signed in to reads `Member: needs a sign-in` (`Member: Same as Visitor` where no page asks for a sign-in yet), and one whose pictures stopped or wait reads `Member: Stopped` or `Member: Waiting its turn`. Where another app's garden holds port 5199, the address printed is on the next free port. Where old versions' own packages are kept in the output folder, a last line says how much room they take, `Old versions’ packages: 1.2 GB, cleared past 2 GB`: the sets used longest ago go past 2 GB.

`--json` gives the same as data: `tree`, `journeys`, and each page's `path`, `name`, `journey`, `status` and `changed` (when its code last changed).

1. The path to the tree, and the live garden's address when one is running.
2. How many pages, in which journeys. Say when the pages were guessed from paths in the code ("Pages guessed from paths in the code."), and when the scan stopped before the last file ("Stopped at 20,000 files, so pages may be missing.").
3. What is pending: pages no browser has opened yet, and what would open them (a running dev server, a sign-in).
4. The pages whose code changed most recently, when the user asked what changed.

## Behaviour history

The local Changes panel can replay configured behaviour examples on the code before and after a prompt or commit. **Find when this changed** checks recent historical revisions using the same example. **Keep this outcome** saves the chosen side for future comparisons. On Node.js 25 or later, an app can add named fixture examples to `settings.behavior` in `.vibegarden/tests.json`, with an app-relative module exporting a self-contained Web Request handler. The local garden then runs those examples in the background on every change they match. Use synthetic fixture data. The runner works without the app's saved sign-in or a live database.

## Acting on a request from the garden

In a garden, **Edit page** over an open page (the running app in a live garden, or the page's picture) lets the user click parts and write what should change on each; the edits wait in the box under **Changes** with anything typed there, and **Send to Claude Code** hands them to an open session, or **Copy prompt** copies them to paste to you. When such a request reaches you ("Each note points at one part of a page…"), check each named file and line before editing: the notes were picked earlier, and the code may have moved since.

## Words

Talk to the user as the viewer does. A page the browser opened says nothing; one it hasn't is **pending**, and you say why ("found in the code, never opened", "couldn't get in"). A journey is named by who is using the app, then the state they are in: **Visitor**, **Member · Signed in**, **Member · Owner**, **Member · Collaborator**; the role's `user` names who and its `label` names the state. File names, lines and commits are for you; give them to the user only when they ask, or beside the plain words when a change needs them.

## Role config

Saved sign-ins (`vibegarden signin`) are journeys by themselves. A role config, passed with `--config`, adds what a sign-in can't say: a journey that starts on a record, or a different name for who or the state. It can reuse a saved sign-in by naming the same role or pointing at its file (`signin` prints where it kept it).

```json
{
  "roles": [
    { "name": "member", "user": "Editor" },
    { "name": "owner", "storageState": "/absolute/path/to/.vibegarden/.sessions/my-app/member.json", "startPaths": ["/articles/example-id"], "verifyText": "Publish" }
  ]
}
```

`user` and `label` are optional. `user` names who is using the app instead of Visitor, Member or the role's name; owner and collaborator belong to Member unless it says otherwise. `label` names the state instead of Signed out, Signed in, Owner or Collaborator. The viewer picks a journey by who, then by state; with more than one journey it opens on the journey chosen last time if it has pages to show, else the first that has, with a person round the tree for each user.
Keep auth state files outside generated output. They can contain session credentials. The generated artifacts never embed them.
