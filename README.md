# Vibegarden

**A vibecoding development environment (VDE): work from your app, not its files.**

Nobody reviews every line of code anymore. Agents make commits by the hundred, contributors keep sending pull requests, and you still need to know what's being built. A diff tells you which lines changed, not what the page looks like now.

An IDE is built around files. A VDE is built around the app: its pages, what each prompt did to them, and a look at a change before you commit it.

![Drawing: a leafy tree on a hill, with an app's nine pages pictured on its branches. One prompt, "Add yearly prices, and make the free trial 30 days", runs to the tree and lights up the two pages it changed, Home and Pricing. Beside it: The vibecoding development environment. An IDE shows you files. A VDE shows you your app](docs/images/sample-sitemap.webp)

Start your dev server, then in your app's folder:

```sh
npx vibegarden
```

The tree opens in your browser. It comes from your routes and your git history, with no model involved, so it works on changes already made.

### Your whole app, as a tree

Every page is a branch with its picture, so you see the entire sitemap at once. Click a page to open it.

### What each prompt changed, page by page

A prompt you typed to Claude Code is listed with what it did: the pages that look different, before and after, and the logic that changed behind them. Go through them a page at a time. The list starts with five changes from your history and adds each one you make after that. A commit made without a prompt is listed the same way, and a pull request you merged or squashed is one change, under its own title.

![Animated drawing: "Add yearly prices, and make the free trial 30 days" is typed to a coding agent in its desktop app. The work comes in under it, one tool call after another. It takes before screenshots of the Pricing and Home pages, shown inline. It edits Pricing.tsx and Home.tsx, each with its changed lines. It takes after screenshots of both pages, now changed. The agent says it is done, and under that comes the line "Vibegarden: edited Pricing and Home. See it on the tree", with a link to localhost:5173/vibegarden. A click on it opens the VDE: on the left, under a back arrow and “In worktree yearly-prices”, a chat of prompts, each answered with the pages it changed, the newest on a card that pictures them and says Not committed yet, over a box to type the next, the app as a leafy tree in the middle, with only Pricing and Home named, lit and pictured on it, and the two pages on the right, turning from before to after as a slider is dragged. Pricing gains a Monthly and Yearly switch and lower prices, and its logic now takes 20% off. Home offers a free trial of 30 days instead of 14, and so does its logic. Then the chat is scrolled up to older changes. A click on what “Make the uploader nicer, and allow bigger files” changed lights Files on the tree instead. Its bare Choose file button turns into a place to drop files, and under it its logic now takes PDF, JPG and PNG instead of PDF alone, 50 MB instead of 5 MB, and 10 files at once instead of 1. A click on “Deleted Blog, Jobs” shows those two pages dropping off the tree, their places left empty and marked Deleted](docs/images/before-after.webp)

### The change, before you commit it

An edit is listed as soon as it is saved, and its before and after follow. In Claude Code, a hook ends a turn that changed your app with a link to the change:

```
Vibegarden: edited Checkout and Cart. See it on the tree: http://localhost:5173/vibegarden/#change=4f1c2d3e
```

These three work today, and [sending an edit to your agent](docs/guide/send.md#send-to-your-agent) is in beta. The rest of the VDE isn't built yet. Vibegarden still misses many changes in logic, so use it to see where to look, not to skip the review. [Known issues](docs/known-issues.md) says what it misses.

## What it does to your app

The first time you run it in a Vite or Next.js app, it also puts the garden in your app's own dev server, at `/vibegarden`, and lists the files it changed: your dev config and `package.json`, a Claude Code hook, and a note that asks your coding agent to write down what each change did. It asks nothing first ([everything it changes](docs/guide/init.md#what-it-changes)). To leave your app as it is, run `npx vibegarden --no-init`.

- **It runs on your computer**, never in a build, and the prompts it lists never leave it.
- **It only looks.** The browser that takes the pictures clicks nothing in your running app, and can't save to local addresses or your app's own Supabase. If your app saves to another hosted backend, [name it in the settings](docs/guide/settings.md#the-settings-file) so saves there are stopped too.
- **Signed-in pages** are drawn with your own browser's sign-in or a made-up account. [How that works](docs/guide/sign-in.md), and what those pages can read.

## Commands

| Command | What it does |
|---|---|
| `vibegarden` | Draw the tree. At a terminal it stays live while your dev server runs; otherwise it saves the tree as one page and exits |
| `vibegarden signin [who]` | Sign in once; the garden then pictures that user's pages too |
| `vibegarden init` | Put `/vibegarden` in the app's own dev server, with a small bubble on every page that opens it |
| `vibegarden traffic <file>` | Show measured traffic on the garden |

[Every option, and what it prints and saves](docs/guide/command.md).

## Let your agent do it

Add the skill, then ask your agent to "show this app as a Vibegarden". It draws the tree first, then runs `vibegarden init` for you and says which files it changed. It is also the way in for [app builders](docs/guide/app-builders.md), where there is no terminal.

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

## Guides

- [Reading the tree](docs/guide/the-tree.md): what every mark means, and how to get about
- [Changes](docs/guide/changes.md): what the list shows, and how the garden compares a page before and after
- [Edit a page and send it to your agent](docs/guide/send.md): point at a part of a page and say what should change
- [The garden in your dev server](docs/guide/init.md): what `init` changes, the bubble and the Claude Code hook
- [Signed-in pages](docs/guide/sign-in.md): your own sign-in, and demo logins
- [In an app builder](docs/guide/app-builders.md): Lovable, Bolt and Replit
- [The command](docs/guide/command.md): options, output, files and limits
- [Settings](docs/guide/settings.md), [behaviour before and after](docs/guide/behaviour.md) and [measured traffic](docs/guide/traffic.md)

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how to set up and check a change, [SECURITY.md](SECURITY.md) how to report a security problem privately, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) how we treat each other. What changed in each release: [CHANGELOG.md](CHANGELOG.md).

## License

[Apache-2.0](LICENSE), copyright 2026 The Vibegarden authors. You may use, change and redistribute Vibegarden, including the skill on its own and in commercial work. If you redistribute it or build on it, keep the [LICENSE](LICENSE) and [NOTICE](NOTICE) files with your copy and mark the files you changed. The skill folder carries its own copies of both, so they travel with it when it is installed or shared.
