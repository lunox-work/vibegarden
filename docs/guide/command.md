# The command, its options and output

What `npx vibegarden` does, prints and saves.

## Options

| Option | Effect |
|---|---|
| `--open` | Open the tree, even when output is piped (as an agent runs it) |
| `--no-open` | Don't open the tree, even from a terminal |
| `--no-init` | Leave the app as it is: don't run `init` on the first run |
| `--json` | Print the run as JSON instead of the summary: the tree's path, the journeys, and each page with its name, journey, status and when it last changed. Opens nothing |
| `--live` | Keep the live garden running even when no dev server answers (an agent starting it in the background uses this; the garden says when the app is down, and looks for it again meanwhile) |
| `--port N` | The live garden's port (5199). Where this app's garden already holds it, that one is opened; where another app's garden does, the next free port is used and printed |
| `--out <dir>` | Write somewhere other than `~/.vibegarden/<repo>` (`<repo>-1a2b3c4d` when another project in a folder of the same name had it first) |
| `--app <dir>` | In a monorepo, the app to read. By default, the first workspace with a router (Next.js, React Router, Remix, TanStack, SvelteKit, Nuxt, Astro, Vue Router) |
| `--config <roles.json>` | Journeys beyond the ones found in the code |

Each command takes `--help`. `signin` takes `--window`, `--url` and `--session-path` ([signed-in pages](sign-in.md)); `init` takes `--preview`, `--no-open` and `--no-hook` ([the garden in your dev server](init.md)); `traffic` takes `--app`, `--out` and `--preview` ([measured traffic](traffic.md)). `shots` takes none: your coding agent runs it, for [the before and after in its chat](changes.md#in-your-agents-chat).

## The live garden

Start your app's dev server, then, in its folder, run `npx vibegarden`. It finds the dev server running from that folder, whatever port it chose (where the machine can't say which process serves a port, the one your Vite config or dev script names, else the usual ones), and keeps the tree live at `http://localhost:5199/vibegarden/`. It prints that address and opens it straight away; the summary follows in the terminal once the code is read, and the saved files a little after. The garden forwards app pages and development websockets, so the app works through the same address, and follows your dev server if it comes back on another port. Run from a script, a pipe or CI, `vibegarden` always saves the tree and exits. When your dev server already serves `/vibegarden` (after `vibegarden init`), it opens that garden instead of starting a second one. The first time on a computer, it also gets the browser that takes the pictures ready, in the background.

If your dev server is running, the garden opens at once at `http://localhost:5199/vibegarden/`, before anything is read: the tree draws itself a few seconds later, then a picture of each page and the latest change before and after, side by side. The first change and three between follow, each with the tree as it was then. It stays live, updating as you save, until you press Ctrl-C. If your dev server isn't running, Vibegarden reads the code, saves the tree, opens it and exits.

## What it prints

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

## What it saves

In `~/.vibegarden/<repo>/`:

| File | What it is |
|---|---|
| `index.html` | The tree, as one page that works offline |
| `flow.json` | The graph behind the tree |
| `shots/`, `pictures.json` | The pictures a live garden took of each page |
| `shots-in-chat/` | The before and after [your agent showed you](changes.md#in-your-agents-chat), for a week |
| `signin/log.jsonl` | Each try a live garden made at getting in as your app's users, and why it didn't work: names and paths only, never a cookie's or token's value. Send it when a sign-in doesn't work |

## Limits

Vibegarden reads framework routes, with a path-string fallback for unknown frameworks; the garden says when pages were guessed. It does not run or write tests, create accounts, record sessions, or prove that every code path is reachable. Pictures are taken by a live garden only, of Visitor pages and of signed-in accounts with a saved sign-in; a page whose address has a parameter (`/projects/:id`) is pictured once a pictured page links to one. Pictures at tablet and phone sizes are Chromium windows, not real devices. Edit page ties parts to code only in development builds that say where each element is written. The picture browser can't save to local addresses, to your app's own Supabase or to the hosts in `settings.writeHosts`; a save to any other host still goes through, and nothing reports it yet. [Known issues](../known-issues.md) has the rest.

`vibegarden test`, `before` and `after` are not commands for now: drawing tests as leaves, replaying them and recording each edit as it was made are set aside in [stash/](../../stash/README.md).
