# The garden in your dev server

What `vibegarden init` changes, and the bubble it puts on your app's pages. The [README](../../README.md#open-a-live-garden) has the short version.

```sh
npx -y vibegarden@latest init
```

(`-y` skips npx's own question, and `@latest` makes sure an older copy npx kept isn't the one that runs.)

| Option | Effect |
|---|---|
| `--preview` | Set it up for an app builder's preview ([In an app builder](../../README.md#in-an-app-builder)) |
| `--no-open` | Don't open the app or the garden at the end |
| `--yes`, `-y` | Accepted, and changes nothing: running it is the go-ahead |

## What it changes

It says what it will do, then does it, asking nothing, at a terminal or from a script or an agent alike:

- It installs vibegarden with your package manager (npm, pnpm, yarn or bun). Where the pnpm or yarn on your computer won't start (corepack's shim can't start pnpm 12, for one), it runs the version your `packageManager` names through npx instead, and says so; where that won't start either, it changes nothing and says which command failed and the line to run yourself. If the install stops, it puts `package.json` and the lockfile back as they were and says whether `node_modules` changed. pnpm 10 and later hold back build scripts your app hasn't allowed (esbuild's, say); init lets that stay a note rather than stop the install, says which ones, and leaves allowing them to you (`pnpm approve-builds`). Vibegarden needs none. A copy linked from a checkout (`npm link vibegarden`) stays out of `package.json`.
- On Vite, it adds the plugin to `vite.config.*` (also where the config is a function, or keeps its plugins in a list of its own first). A Vite app with no `vite.config` but its own `index.html` (Vite's vanilla template) gets a `vite.config.js` with just the plugin.
- On Next.js, it adds the route, and the bubble's two lines in the root layout (`app/layout.tsx`), loaded in development only, and in `pages/_document` when the app has a pages folder too. It also wraps what `next.config` exports, in development only, so a demo login can open pages your server checks; a build gets your own config as it was. Next 14 and older get `experimental.serverComponentsExternalPackages`, the name they know, in place of `serverExternalPackages`.
- On Nuxt it changes nothing, and points at a bare `npx vibegarden`.

It changes `package.json`, the dev config and, on Next.js, the route, the root layout and a pages folder's `_document`, and nothing else. An app set up with Vibegarden 0.5.0 also has its old note for coding agents and its Claude Code hooks taken out (your own words and hooks stay): they recorded each edit as it was made, which is set aside for now. It never edits a config it can't read safely: it prints the lines to add instead.

While vibegarden installs, it gets the browser that takes the pictures ready (Playwright, and Chromium when you have no Chrome: about a minute, once per computer), before it changes your dev config, so a dev server that restarts for the change takes pictures at once; if that fails it says why, and the garden has no pictures until `init` is run again. For an app with database migrations it also installs the SQL reader ([settings](settings.md#what-it-installs-and-where)).

Last, it gives the garden's address on your running dev server (else the port your setup names), and at a terminal opens your app once its dev server serves the garden, or the garden itself where the app has no `index.html` of its own. `--no-open` keeps it closed.

For Next.js App Router, start `next dev --hostname localhost` and open `http://localhost:3000/vibegarden`, using the port that Next prints.

## The bubble

A small Vibegarden bubble then sits in the bottom right corner of every page while the dev server runs: click it for the page count and **Open the garden**. It shows only to you, on your dev server: never in a build, and not in automated browsers. A framework that renders its pages through Vite (SvelteKit, React Router's framework mode) gets it too. Nuxt, and a Next.js app with only a pages folder, run beside a bare `vibegarden`, which puts it on every page it passes on, as it does for any app.

On the pages you open, it also tells the garden their address, so a page like `/events/:id` that no link in the garden's own visit reached gets its picture at the event you opened: only the path, never what follows a `?` or `#`, and only on this computer. On a Vite app it also hands your browser's sign-in to the garden while one is wanted ([sign-in](sign-in.md#your-browsers-own-sign-in)).

Turn it off with `vibegarden({ bubble: false })` in `vite.config.*`, or **Hide** it in one tab from its panel.
