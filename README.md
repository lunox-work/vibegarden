# Vibegarden

**Vibecoding Development Environment (VDE). An IDE shows you files. A VDE shows you your app.**

Nobody reviews every line of code anymore. Agents make commits by the hundred, contributors keep sending pull requests, and you still need to know what's being built. A diff tells you which lines changed, not what the page looks like now.

![Gently moving drawing: an app's sitemap as a leafy tree on a hill. Home is at the foot of the trunk, with branches to Projects, Blog and Pricing, and from those to Team, Post and Checkout. Each page says when it last changed and what changed, such as "Team, 5 days ago, seats 10 → 25". One prompt to a coding agent, "Add yearly prices, and make the free trial 30 days", runs to the tree and lights up the two pages it changed just now, shown with their pictures: Home, trial 14 → 30 days, and Pricing, yearly prices added. Beside it: Vibecoding Development Environment, its V, D and E in blue. An IDE shows you files. A VDE shows you your app](docs/images/sample-sitemap.webp)

Vibegarden draws your web app's sitemap as a tree, and shows on it what each prompt changed. Here one prompt changed two pages: Home, where the free trial went from 14 to 30 days, and Pricing, which gained yearly prices.

Start your dev server, then in your app's folder:

```sh
npx vibegarden
```

Just looking? `npx vibegarden --no-init` shows you the same tree and changes none of your files. Without it, the first run in a Vite or Next.js app also [sets the garden up in your app](#what-it-does-to-your-app).

The tree opens in your browser. It comes from your routes and your git history, with no model involved, so it works on changes already made. The first before and after takes a few minutes more, since Vibegarden runs your app as it was on each side of the change. Until then the change says **Building**.

- **Your whole sitemap at once.** Point at a page to see its picture and when it last changed. Click it to open it.
- **Changes by page, not by file.** A list beside the tree has the prompts you typed to Claude Code and the commits made without one, each with the pages it changed.

## From a prompt to before and after

![Animated drawing: "Add yearly prices, and make the free trial 30 days" is typed to a coding agent in its desktop app. The work comes in under it, one tool call after another. It edits Pricing.tsx and Home.tsx, each with its changed lines. Then it takes before and after screenshots of the Pricing and Home pages, shown inline: a row of how they were and a row of how they are now. The agent says it is done, and under that comes the line "Vibegarden: edited Pricing and Home. See it on the tree", with a link to localhost:5173/vibegarden. A click on it opens the VDE: on the left, under a back arrow and “In worktree yearly-prices”, a chat of prompts, each answered with the pages it changed, the newest on a card that pictures them and says Not committed yet, over a box to type the next, the app as a leafy tree in the middle, with only Pricing and Home named, lit and pictured on it, and the two pages on the right, turning from before to after as a slider is dragged. Pricing gains a Monthly and Yearly switch and lower prices, and its logic now takes 20% off. Home offers a free trial of 30 days instead of 14, and so does its logic. Then the chat is scrolled up to older changes. A click on what “Make the uploader nicer, and allow bigger files” changed lights Files on the tree instead. Its bare Choose file button turns into a place to drop files, and under it its logic now takes PDF, JPG and PNG instead of PDF alone, 50 MB instead of 5 MB, and 10 files at once instead of 1. A click on “Deleted Blog, Jobs” shows those two pages dropping off the tree, their places left empty and marked Deleted](docs/images/before-after.webp)

1. **Prompt your coding agent as usual.** When it has changed your app, Claude Code ends its turn with a link, before you commit anything:

   ```
   Vibegarden: edited Pricing and Home. See it on the tree: http://localhost:5173/vibegarden/#change=4f1c2d3e
   ```

2. **Open the link to see the pages it changed**, before and after: side by side, with a slider, or as a morph from one to the other.
3. **Look at the logic behind them too**, in plain words, such as a trial of 14 days that is now 30, or a file limit raised from 5 to 50 MB.
4. **Go back to older changes.** The list starts with five from your history and adds each one you make after that. A page that a change deleted is marked Removed.

Your agent is also asked to show you the before and after in its chat. It does so once its edits are done, for three pages at most, as files or links to them ([how](docs/guide/changes.md#in-your-agents-chat)). The link comes from a Claude Code hook that Vibegarden adds. Edits by another agent, or by hand, are listed as soon as they are saved, under "Not committed yet".

Both pictures so far are drawings of a made-up app, so the real garden doesn't look quite like them. From 1 December to 6 January its tree is a Christmas fir, until you turn that off with the star at the top right. The four steps work today. Typing the next prompt in the garden and [sending it to your agent](docs/guide/send.md#send-to-your-agent) is in beta. Vibegarden still misses many changes in logic, so use it to see where to look, not to skip the review. [Known issues](docs/known-issues.md) says what it misses.

## In the pipeline: see what breaks

**Not built yet.** We plan for every change to be tested on every page of the tree. This drawing, with the same made-up app, shows the idea.

![Animated drawing, headed "See what breaks. Every change is tested on every page.": beside an app's tree of pages, "Add support for EUR (€)" is sent to a coding agent in a chat. The agent edits Pricing, and a stream of blue water carries the change to the Pricing page, which gains a switch from $ to €. Then a CI card joins the chat, says "Testing 7 pages" over a bar in seven parts, and counts up to 7/7. A green line climbs from Home up every branch, and a soft green light sweeps across each page as it is tested. Five pages pass and shrink to green ticks on their branches. Team and Checkout get a red cross, the leaves around them wither, and they open large in the middle of the tree, each held up by its own branch: for someone paying in USD, an extra seat on Team went from $24 to €24, and the total on Checkout from $24 to $0. The card opens too: "This change broke 2 pages", "USD teams see the price in €", "USD customers pay $0", and why, "EUR replaced USD prices". A click on "Fix both" sends that as the next message, and a green stream runs back to the tree as the two are fixed and tested again. Both turn green and say "fixed", the leaves come back, and the CI card says "All 7 pages work"](docs/images/ci-on-the-tree.webp)

A change to one page can break another that nobody thought to open. Here euros on Pricing break Team and Checkout for people who pay in dollars. After each change, CI would test all the pages, show on the tree which ones broke and why, and let you ask your agent to fix them.

## What it does to your app

The first time you run it in a Vite or Next.js app, it also puts the garden in your app's own dev server, at `/vibegarden`, and lists the files it changed: your dev config and `package.json`, a Claude Code hook, a rule that lets Claude Code run `npx vibegarden shots`, and a note that asks your coding agent to write down what each change did and show you its before and after. It asks nothing first ([everything it changes](docs/guide/init.md#what-it-changes)). To leave your app as it is, run `npx vibegarden --no-init`.

- **It runs on your computer**, never in a build, and the prompts it lists never leave it. Somebody who only gets your repository is [asked first](docs/guide/settings.md#what-is-yours-is-asked-for-first) before it saves their prompts or uses their `.env` files. A before and after your agent shows you in its chat may go through that agent's own service; pages opened with your sign-in are never among them.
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
