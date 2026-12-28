# Vibegarden

**See what your agents and contributors changed in your web app, page by page.**

Nobody reviews every line of code anymore. Agents make commits by the hundred, contributors keep sending pull requests, and you still need to know what's being built. A diff tells you which lines changed, not what the page looks like now.

So Vibegarden draws your app as a tree: every page a branch with its picture, and its recent changes before and after. It reads your git history, so it works on changes already made. A pull request you merged or squashed is one change, under its own title.

Start your dev server, then in your app's folder:

```sh
npx vibegarden
```

![Your web app, as a Christmas tree: a sample app with a bauble for each page, and the dates of its changes in a line under the tree](docs/images/sample-sitemap.webp)

The tree opens in your browser. It comes from your routes and your git history, with no model involved. From 1 December to 6 January it is a Christmas tree, and for two weeks either side of Chinese New Year a plum tree in flower, hung with red pockets. The star and lantern switches beside the sun/moon turn either on or off, from December until the Lantern Festival.

Click a change to see every page it touched before and after:

![See what your agent changed: a sample app's pricing page before and after, with the new Monthly and Yearly switch outlined](docs/images/before-after.webp)

It still misses many changes in logic, so use it to see where to look, not to skip the review. [Known issues](docs/known-issues.md) says what it misses.

Where we're taking it: a visual development environment, where you work from the app and not its files. Seeing what changed works today, and [sending an edit to your agent](#send-to-your-agent) is in beta. The rest isn't built yet.

The first time you run it in a Vite or Next.js app, it also puts the garden in your app's own dev server (`vibegarden init`, below) and lists the files it changed. To leave your app as it is, run `npx vibegarden --no-init`.

If your dev server is running, the garden opens at once at `http://localhost:5199/vibegarden/`, before anything is read: the tree draws itself a few seconds later, then a picture of each page and the latest change before and after, side by side. The first change and three between follow, each with the tree as it was then. It stays live, updating as you save, until you press Ctrl-C. If your dev server isn't running, Vibegarden reads the code, saves the tree, opens it and exits.

- **Pages are branches.** Click one to open it: while your app runs, the page itself, live, as the user you picked, at desktop, tablet and phone sizes; otherwise its picture.
- **Each page says when it last changed**, and who changed it: Claude Code, Lovable, or whoever committed it. When the code behind a page changes (an API route it calls, a table it reads), the page says that too.
- **Five changes say how the app got here**, down the left of the tree: the latest, the first and three between. Click one to see every page it changed before and after, or a page of it to see that page alone. A date under the tree shows the app as it was then.
- **Point at a part of a page and say what should change.** Send your edits straight to your coding agent.

> Vibegarden used to draw tests as leaves and replay them, and to record each Claude Code edit as it was made, through hooks that held the agent to it. That work is set aside while the focus is on an app's history of changes, and kept whole in [stash/](stash/README.md); `vibegarden test`, `before` and `after` are not commands for now. The before and after in **Changes** is not that recording: it is made from your git history, by running both versions.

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

Start your app's dev server, then, in its folder, run `npx vibegarden`. It finds the dev server running from that folder, whatever port it chose (where the machine can't say which process serves a port, the one your Vite config or dev script names, else the usual ones), and keeps the tree live at `http://localhost:5199/vibegarden/`. It prints that address and opens it straight away; the summary follows in the terminal once the code is read, and the saved files a little after. The garden forwards app pages and development websockets, so the app works through the same address, and follows your dev server if it comes back on another port. Run from a script, a pipe or CI, `vibegarden` always saves the tree and exits. When your dev server already serves `/vibegarden` (after `vibegarden init`), it opens that garden instead of starting a second one. The first time on a computer, it also gets the browser that takes the pictures ready, in the background.

The tree appears as soon as your routes are read, the whole sitemap in bare wood, and each branch comes into leaf as the garden takes its page's picture, one journey at a time, Visitor's first. A coloured line runs through a branch when a person can click their way to that page; a dot at its tip is filled once the browser has opened the page and hollow while it is **pending**. A pending page says why and what to do next: start your dev server, or sign in. A page the garden couldn't open lies on the ground as a **Stuck page**, and one nobody links to grows by the trunk as a **Helper page**. [Reading the tree](docs/guide/the-tree.md) says what every mark means, and how to get about.

The first `npx vibegarden` you run at a terminal in an app puts `/vibegarden` on the app's own dev server, and lists the files it changed. It does so once: take Vibegarden out again and it stays out. `--no-init` skips it, and a script, a pipe, CI, `--json`, `--config` and an app builder's shell never do it. To run that step yourself:

```sh
npx -y vibegarden@latest init
```

It installs vibegarden with your package manager and adds the Vite plugin, or the Next.js route with the bubble's lines in the root layout, asking nothing; it changes `package.json`, the lockfile, the dev config, `.claude/settings.json`, a note for your coding agent in `AGENTS.md` (and `CLAUDE.md`), a line in `.vibegarden/.gitignore`, and, on Next.js, the route, the root layout and a pages folder's `_document`, and nothing else. It never edits a config it can't read safely: it prints the lines to add instead. A small Vibegarden bubble then sits in the bottom right corner of every page while the dev server runs, only for you and never in a build: click it for the page count and **Open the garden**. `--preview` sets it up for an app builder's preview, and `--no-open` keeps the browser closed at the end. [The garden in your dev server](docs/guide/init.md) has what it changes on each framework, and the bubble.

In Claude Code, a turn that changed a page or something behind one then ends with a line that says so, with a link that opens the change on the tree:

```
Vibegarden: edited Checkout and Cart. See it on the tree: http://localhost:5173/vibegarden/#change=4f1c2d3e
```

It comes from a hook in `.claude/settings.json` that asks no model, says nothing to the agent and never stops an edit or a turn. Another waits for what you [send from the garden](#send-to-your-agent). `npx vibegarden init --no-hook` takes both out ([more](docs/guide/init.md#the-line-in-claude-code)).

The note in `AGENTS.md` asks your coding agent, whichever it is, to write down what each change did, in a small file that goes in with the change. **Changes** shows its lines under **From your agent’s note**, beside what the garden finds in the code by itself. It also asks for a line for each thing you asked for, which stays on your computer, and Changes says what it found for each. `"changes": "deterministic"` in your [settings](docs/guide/settings.md#the-settings-file) goes by the code alone ([more](docs/guide/changes.md#from-your-agents-note)).

## Signed-in pages

Visitor pages are pictured as they are. For a signed-in user's pages, sign in yourself, once per account, with the dev server running:

```sh
vibegarden signin            # a member
vibegarden signin admin      # another account, by its role name
```

After `vibegarden init` this opens the garden in your own browser, where your app's own sign-in page shows over it; otherwise, and with `--window` or for another account, a separate Chrome window opens on the app. Often there is nothing to press: a garden at your app's own address takes a copy of the sign-in your browser already holds for the app, and checks that it opens a page a visitor is kept out of. With no sign-in to hand, the garden uses a **demo login**: a made-up account, built from your app's code, that exists only for the garden's own browser, so pages draw as if someone were signed in and no account is made. A user who still needs a sign-in stands greyed out under a padlock round the tree, with one **Sign in** button. A saved sign-in is kept in `~/.vibegarden/.sessions/<repo>/`, readable only by you and never in the output. [Signed-in pages](docs/guide/sign-in.md) has every way in, what a demo login reads and saves, and the options.

## When a page last changed

Hovering a page on the tree shows when its code last changed beside its picture ("Changed 5 min ago", by Claude Code, Lovable or whoever committed it, or "Not committed yet"); an open page's **Changes** have that change's words and its commit, where it is one of the changes shown. The times come from the repository's git history, read when the garden starts; a file only one page uses counts for that page, a shared one for none.

When the code behind a page changes (an API route it calls, a Supabase edge function, a table it reads), a thin vein of warm light runs inside that page's branch for a day, and the hover card says when it changed, under "Code behind it". The page's **Changes** name the route, function or table.

## Changes

See what your agent changed, page by page. **Changes**, the column down the left of the tree, starts with five from your app's history, the first at the top and the latest at the foot, with three between them, evenly spaced. Those five stay, and every change you make after that is added under them. Each is a prompt you typed to Claude Code in the app, a commit no prompt made (one built in Lovable, a hand edit), or what you haven't committed yet, with how many pages look different after it (**4 visual**) and how many things changed behind them (**2 logic**). An edit shows as soon as it is saved, whoever made it: a prompt's own, through Claude Code's edit tools or, with `vibegarden init`'s hook, the shell; anything else (a hand edit, another agent, a sync) under **Not committed yet**, until it is committed. Click its card to see every page it changed before and after, then one of its pages to see that page alone, with what changed outlined and said in lines (“Title larger, 18 → 24 px”); a rule read from the code (“Max upload size: 10 MB → 100 MB”) and what a database migration does are said the same way, each page with one having a button of its own; the count of logic turns the card over to them, and its commit opens from its time. A change's date, or the same date under the tree, shows the tree as that change left the app, and **Live** comes back. The pages counted are compared already, so they open at once. Open a page and the list is those of these changes that touched it.

The local garden makes the latest change ready beside the pictures of the tree, then the other four one after another, then each change you make after that, and nothing else until you open it. One still on its way says **Building**; click it and it goes next. An old version whose packages differ runs on those installed now where they fit its ranges, else on its own, installed into the output folder with no install scripts run and cleared, oldest used first, past 2 GB. Prompts never leave your computer. [Changes](docs/guide/changes.md) has how the list reads and how the garden compares; [behaviour before and after](docs/guide/behaviour.md) compares named examples of your app's own handlers.

## Point at a part and ask

Open a page in the live garden and press **Edit page** in its address bar. The app holds still, and Vibegarden reads the parts on screen: what each part is, where it is, and, when the app says so, where it is in the code. To note something further down, turn Edit page off, scroll, and turn it on again. In a saved garden, Edit page works the same over the page's picture, whose parts were read when it was taken; a live garden doesn't offer it while your dev server is stopped. Move over the page to see each part named, click one, and write what should change there. **Wider part** picks the part around it, such as the whole card around a button. Add as many edits as you like, on one page or several, at any of the screen sizes (**Desktop**, **Tablet** and **Phone**: on a phone three icons, past it one button that steps through them).

Each edit goes into the box under **Changes**, with anything you type there, and one **Send** hands it all to your agent: [where it goes](#send-to-your-agent).

Where a part is in the code comes from the app's development build: React 18's development source, React 19's element stacks mapped through the dev server's source maps, `lovable-tagger`, or `data-lov-id` and `data-component-*` attributes. A part that is a whole shared component, such as a `Button` from a UI kit, names the file and line that use it first and the component's own file second, so a change to one button doesn't land on all of them. Other frameworks get each part's kind, name and place on the screen, which an agent can search for. The request says when its pictures were taken, since the code may have moved since. Edits stay in your browser until you send them or take them out.

## Send to your agent

In beta. Type in the box under **Changes**, or pin edits with **Edit page**, and press **Send**. The box says where it goes, and you can choose:

| You work in | What Send does |
|---|---|
| Claude Code, with a session open in the app's folder | The prompt goes into that session, in the terminal or the desktop app. The garden says when it is working and when it is done. |
| Claude Code, with none open | A terminal opens with the prompt filled in. Press Enter to send it. |
| Codex, Cursor | A new chat opens with the prompt filled in. Press Enter to send it. |
| Lovable, Bolt, Replit or anything else | **Copy prompt** copies it, to paste into the chat. A saved garden always does this. A builder's preview has no box: pin edits with **Edit page** and copy them from there. |

Sending into an open session needs the hooks `npx vibegarden init` adds to `.claude/settings.json` (run it again in an app already set up, then reopen Claude Code). The session's own permissions apply: it still asks before anything it would ask about. Only the garden on your own computer can send, and `npx vibegarden init --no-hook` turns it off.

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

Add the skill, then ask your agent to "show this app as a Vibegarden". It draws the tree first, then runs the setup above for you and says which files it changed. It is also the way in for app builders, where there is no terminal.

| Where you build | How |
|---|---|
| Claude Code | `/plugin install vibegarden --marketplace lunox-work/vibegarden`, or in a terminal: `claude plugin marketplace add lunox-work/vibegarden` then `claude plugin install vibegarden@vibegarden` |
| Codex | **Plugins** → **Add a marketplace** → `lunox-work/vibegarden`, then install Vibegarden |
| Cursor, Gemini CLI and other local agents | `npx skills add lunox-work/vibegarden` |
| Replit | In the project's shell: `npx skills add lunox-work/vibegarden` |
| Lovable | **Account settings** → **Skills** (for you) or **Workspace settings** → **Skills** (for the team) → the menu beside **Add skill** → **Import skills** → **GitHub**: `https://github.com/lunox-work/vibegarden/tree/main/skills/vibegarden`. The whole repository's address doesn't work: Lovable wants the folder that holds `SKILL.md` |
| Bolt | **Skills** → **Add skill** → **From GitHub**: `https://github.com/lunox-work/vibegarden`. Import it again to update |
| Emergent | No skill support yet. Paste into the chat: *Set up Vibegarden in this project by following https://github.com/lunox-work/vibegarden/blob/main/skills/vibegarden/builders.md* |

The skill runs `npx vibegarden`'s read-only forms, and `vibegarden init` once in each app, without asking; your agent may still ask you to allow the command. To keep your app as it is, tell it not to change the app. In an app builder it asks before it changes anything.

## In an app builder

Lovable, Bolt and Replit serve the app's preview from their own domains, and the live garden normally answers only on `localhost`. Preview mode lets the builder's preview show it:

```ts
// vite.config.ts
import vibegarden from "vibegarden/vite";
export default defineConfig({ plugins: [react(), vibegarden({ preview: true })] });
```

For Next.js App Router, the route file `app/vibegarden/[[...path]]/route.ts` loads `vibegarden/next/preview` instead of `vibegarden/next`. With a shell, `npx vibegarden init --preview` makes either edit. Without one, the skill's agent makes it ([builders.md](skills/vibegarden/builders.md)).

Preview mode reads only. It answers `GET` from any host, and on Vite the one `POST` it takes opens a before and after, which only reads older versions; it never accepts agent requests, never signs in as anyone, and a **Shared preview** tag says, when you point at it, "Anyone with this preview link can see this garden." It still never runs in a build. The garden runs in the builder's sandbox beside the dev server and takes its pictures there, of every page a visitor can open, with the sandbox's own Chromium (Lovable's has one) or one it installs into the sandbox once, never on your computer. On Vite, **Changes** opens a page before and after the same way, starting the older version in the sandbox; the Next.js preview opens none. Where the sandbox's home folder has under 1 GB free, the garden keeps its files in the system's temporary folder instead. Pages behind a sign-in are pictured with a [demo login](docs/guide/sign-in.md#a-demo-login), a made-up account with none of your data, on a Vite app whose pages are drawn in the browser (React Router, Lovable's older stack) and on TanStack Start (Lovable's newer one). Your app's server is told nothing of it, so a page the server itself keeps for signed-in users stays pending, as every such page does on Next.js: to picture those, sync the project to a computer and run it there.

## Show measured traffic

Import a version 1 traffic JSON file, of page views or totals exported from your analytics, into the app's garden, then open **Traffic** on the local dev garden to show measured links and sources:

```sh
vibegarden traffic traffic.json
```

[Measured traffic](docs/guide/traffic.md) has the file's format and the options (`--app`, `--out`, `--preview`).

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
| `--no-init` | Leave the app as it is: don't run `init` on the first run |
| `--json` | Print the run as JSON instead of the summary: the tree's path, the journeys, and each page with its name, journey, status and when it last changed. Opens nothing |
| `--live` | Keep the live garden running even when no dev server answers (an agent starting it in the background uses this; the garden says when the app is down, and looks for it again meanwhile) |
| `--port N` | The live garden's port (5199). Where this app's garden already holds it, that one is opened; where another app's garden does, the next free port is used and printed |
| `--out <dir>` | Write somewhere other than `~/.vibegarden/<repo>` (`<repo>-1a2b3c4d` when another project in a folder of the same name had it first) |
| `--app <dir>` | In a monorepo, the app to read. By default, the first workspace with a router (Next.js, React Router, Remix, TanStack, SvelteKit, Nuxt, Astro, Vue Router) |
| `--config <roles.json>` | Journeys beyond the ones found in the code |

Each command takes `--help`. `signin` takes `--window`, `--url` and `--session-path` ([signed-in pages](docs/guide/sign-in.md)); `init` takes `--preview`, `--no-open` and `--no-hook` ([the garden in your dev server](docs/guide/init.md)); `traffic` takes `--app`, `--out` and `--preview` ([measured traffic](docs/guide/traffic.md)).

### Settings

The browser that takes the pictures runs at 1280 × 800 in UTC, en-US, with reduced motion, and can't save data to a local address. An app with a hosted backend other than its own Supabase names it in `.vibegarden/tests.json` in the app's folder, so saves there are stopped too:

```json
{ "version": 1, "settings": { "writeHosts": ["abc.supabase.co"], "reads": ["POST /auth/v1/token"] } }
```

The same file can set the browser's `timezone` and `locale`, a `devSignin` your app has for development so the garden signs in by itself, and `behavior` examples. Vibegarden reads only `settings` from it and never writes to it. [The picture browser and your settings](docs/guide/settings.md) has each setting, what the first run installs and where, and the `VIBEGARDEN_*` switches.

## Limits

Vibegarden reads framework routes, with a path-string fallback for unknown frameworks; the garden says when pages were guessed. It does not run or write tests, create accounts, record sessions, or prove that every code path is reachable. Pictures are taken by a live garden only, of Visitor pages and of signed-in accounts with a saved sign-in; a page whose address has a parameter (`/projects/:id`) is pictured once a pictured page links to one. Pictures at tablet and phone sizes are Chromium windows, not real devices. Edit page ties parts to code only in development builds that say where each element is written. The picture browser can't save to local addresses, to your app's own Supabase or to the hosts in `settings.writeHosts`; a save to any other host still goes through, and nothing reports it yet. [Known issues](docs/known-issues.md) has the rest.

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how to set up and check a change, [SECURITY.md](SECURITY.md) how to report a security problem privately, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) how we treat each other. What changed in each release: [CHANGELOG.md](CHANGELOG.md).

## License

[Apache-2.0](LICENSE), copyright 2026 The Vibegarden authors. You may use, change and redistribute Vibegarden, including the skill on its own and in commercial work. If you redistribute it or build on it, keep the [LICENSE](LICENSE) and [NOTICE](NOTICE) files with your copy and mark the files you changed. The skill folder carries its own copies of both, so they travel with it when it is installed or shared.
