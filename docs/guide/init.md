# The garden in your dev server

What `vibegarden init` changes, and the bubble it puts on your app's pages.

```sh
npx -y vibegarden@latest init
```

(`-y` skips npx's own question, and `@latest` makes sure an older copy npx kept isn't the one that runs.)

| Option | Effect |
|---|---|
| `--preview` | Set it up for an app builder's preview ([In an app builder](app-builders.md)) |
| `--no-open` | Don't open the app or the garden at the end |
| `--no-hook` | Don't add the [Claude Code hook](#the-line-in-claude-code) and the [rule beside it](changes.md#in-your-agents-chat), or take them out |
| `--once` | Do nothing where `init` has run before on this computer. The skill's agent runs it so |
| `--yes`, `-y` | Accepted, and changes nothing: running it is the go-ahead |

## On the first run

The first `npx vibegarden` you run at a terminal in a Vite or Next.js app runs `init` by itself, asking nothing, then opens the garden. It says so first, and ends with the files it changed. If it fails, it says why, and the garden opens beside your app instead; the next run tries again.

- `npx vibegarden --no-init` leaves the app as it is, for that run.
- It happens once for each app folder. An app that has Vibegarden already is left alone, and one you took it out of stays without it until you run `vibegarden init`. That `init` ran is remembered in `~/.vibegarden/.sessions/.set-up/`, never in your app.
- A script, a pipe, CI, `--json` and `--config` never do it, nor does Replit's or Bolt's shell.

## What it changes

It says what it will do, then does it, asking nothing, at a terminal or from a script or an agent alike:

- It installs vibegarden with your package manager (npm, pnpm, yarn or bun). Where the pnpm or yarn on your computer won't start (corepack's shim can't start pnpm 12, for one), it runs the version your `packageManager` names through npx instead, and says so; where that won't start either, it changes nothing and says which command failed and the line to run yourself. If the install stops, it puts `package.json` and the lockfile back as they were and says whether `node_modules` changed. pnpm 10 and later hold back build scripts your app hasn't allowed (esbuild's, say); init lets that stay a note rather than stop the install, says which ones, and leaves allowing them to you (`pnpm approve-builds`). Vibegarden needs none. A copy linked from a checkout (`npm link vibegarden`) stays out of `package.json`.
- On Vite, it adds the plugin to `vite.config.*` (also where the config is a function, or keeps its plugins in a list of its own first). A Vite app with no `vite.config` but its own `index.html` (Vite's vanilla template) gets a `vite.config.mjs` (`vite.config.js` where its `package.json` has `"type": "module"`) with just the plugin.
- On Next.js, it wraps what `next.config` exports, in development only. That alone serves `/vibegarden`, puts the bubble on your pages and lets a demo login open pages your server checks; a build gets your own config as it was. An app with no `next.config` gets a `next.config.mjs` with just that.
- On Next.js, it adds more only where it can't wrap the config (one a function works out, say), and with `--preview`: a route, `app/vibegarden/[[...path]]/route.ts`, a `serverExternalPackages` entry (`experimental.serverComponentsExternalPackages` on Next 14 and older), and the bubble's two lines in the root layout (`app/layout.tsx`), and in `pages/_document` when the app has a pages folder too. Versions 0.6.23 and older set every app up this way. That keeps working, and `init` leaves it as it is.
- On a static Next.js site (`output: "export"`), it never adds the route, since `next build` can't export one. Versions 0.6.14 and older wrote one there that stopped the build; run `init` again and it is taken out, unless you changed it. `--preview` needs the route, so it sets nothing up on such a site.
- On both, it adds a hook to `.claude/settings.json` at the root of your repository, for [the line in Claude Code](#the-line-in-claude-code), and to the same file the one rule `Bash(npx vibegarden shots)`, so Claude Code can [show you the before and after](changes.md#in-your-agents-chat) without asking first. The rule allows that command and nothing else, and isn't added where your own rules ask about it or deny it. Never with `--preview`.
- On both, it adds a short marked note to `AGENTS.md` that asks your coding agent to [write down each change](changes.md#from-your-agents-note) and [what you asked for](changes.md#what-you-asked-for), to [show you the before and after](changes.md#in-your-agents-chat), and to say what changed in the description of a pull request it opens, below your own words. What you asked for is kept out of git by a line in `.vibegarden/.gitignore`. Claude Code reads `CLAUDE.md`: where there is none, it writes one that only points at `AGENTS.md`, and where yours doesn't, the note goes there too. For an app in a folder of its repository, the same files at the repository's top get a line that leads to the app's note, since a change to the app may be made in a package beside it. On Replit and Bolt it also goes in `replit.md` or `.bolt/prompt`. With `"changes": "deterministic"` in your [settings](settings.md#the-settings-file) it writes none, and takes its own out. With `--preview` it writes no `CLAUDE.md`.
- On Nuxt it changes nothing, and points at a bare `npx vibegarden`.

It changes `package.json`, the lockfile, the dev config and, on a Next.js app whose config it can't wrap, the route, the root layout and a pages folder's `_document`, `.claude/settings.json`, the note in your coding agent's files, and `.vibegarden/.gitignore`, and nothing else. An app set up with Vibegarden 0.5.0 also has its old note for coding agents and its four old Claude Code hooks taken out (your own words and hooks stay): they recorded each edit as it was made, which is set aside for now. It never edits a config it can't read safely: it prints the lines to add instead. It ends with the list: "Files changed: package.json, package-lock.json, vite.config.ts, AGENTS.md, CLAUDE.md, .claude/settings.json".

While vibegarden installs, it gets the browser that takes the pictures ready (Playwright, and Chromium when you have no Chrome: about a minute, once per computer), before it changes your dev config, so a dev server that restarts for the change takes pictures at once; if that fails it says why, and the garden has no pictures until `init` is run again. For an app with database migrations it also installs the SQL reader ([settings](settings.md#what-it-installs-and-where)).

Last, it gives the garden's address on your running dev server (else the port your setup names), and on Vite, at a terminal, opens your app once its dev server serves the garden, or the garden itself where the app has no `index.html` of its own. On Next.js it only gives the address. `--no-open` keeps it closed.

For Next.js App Router, start `next dev --hostname localhost` and open `http://localhost:3000/vibegarden`, using the port that Next prints.

## Sending from the garden

The same file gets a second hook, which waits beside each Claude Code session open in the repository for what you send from the garden ([how it works for you](send.md#send-to-your-agent)). It hands over your words when you press **Send** and does nothing otherwise. It is one small process for each open session, and ends with it. `claude -p`, scripts and CI are left alone. `--no-hook` and `VIBEGARDEN_HOOK=0` turn it off with the line above.

## The bubble

A small Vibegarden bubble then sits in the bottom right corner of every page while the dev server runs: click it for the page count and **Open the garden**. It shows only to you, on your dev server: never in a build, and not in automated browsers. A framework that renders its pages through Vite (SvelteKit, React Router's framework mode) gets it too. Nuxt, and a Next.js app with only a pages folder, run beside a bare `vibegarden`, which puts it on every page it passes on, as it does for any app.

On the pages you open, it also tells the garden their address, so a page like `/events/:id` that no link in the garden's own visit reached gets its picture at the event you opened: only the path, never what follows a `?` or `#`, and only on this computer. On a Vite app it also hands your browser's sign-in to the garden while one is wanted ([sign-in](sign-in.md#your-browsers-own-sign-in)).

Turn it off with `vibegarden({ bubble: false })` in `vite.config.*`, or by taking `{ bubble: true }` out of `next.config.*` (or the `bubble.js` line out of your root layout, where `init` put it there), or **Hide** it in one tab from its panel.

## The line in Claude Code

When a Claude Code turn ends having changed a page, or something behind one, you get one line under the reply:

```
Vibegarden: edited Checkout and Cart. See it on the tree: http://localhost:5173/vibegarden/#change=4f1c2d3e
```

The link opens that change in the garden: every page it changed before and after once the garden has compared one, else its card in **Changes**. Where no garden of the app is running, the line gives the command that brings one up.

- It speaks for pages, components, styles, API routes, server actions, migrations, the database schema and rules in the code. A question says nothing, and neither do docs, tests, configs, formatting, comments and types.
- It works from your files and your routes, asks no model, and says nothing to the agent. It never stops an edit or a turn, and any error is silence. It takes about a second at the end of a turn that changed code, and a few in a large app.
- What you had changed before the turn isn't counted. After a turn that ran the shell, anything else saved meanwhile is.
- In a clone where vibegarden isn't installed it does nothing.
- Where your `.gitignore` leaves `.claude/` out, the hook is on this computer alone.
- Claude Code reads `.claude/settings.json` from the folder it is started in, so in a monorepo start it at the root.

To take it out for everyone who shares the file, run `npx vibegarden init --no-hook`. To silence it for yourself alone, put this in `.claude/settings.local.json`:

```json
{ "env": { "VIBEGARDEN_HOOK": "0" } }
```
