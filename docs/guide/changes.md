# Changes

What a live garden shows of your app's history, and how it compares a page before and after.

## The list

Past a phone's width, **Changes** is the column down the left of the tree; the button at the right of the bar over it folds it away and back. On a phone it is a sheet, and when something changes a message under the **Changes** button says who did it, when, and to which pages ("Lovable · 1 min ago · Edited Home and Super Admin"): click it, or a page's name, to see that page before and after.

It starts with five changes from your app's history, the first at the top and the latest at the foot:

| Row | Which change |
|---|---|
| 5, **First** | the first one that touched a page |
| 4 | halfway between 5 and 3 |
| 3 | halfway between 5 and 1 |
| 2 | halfway between 3 and 1 |
| 1, **Live** | the latest one that touched a page (**Latest** in a saved file, or while your app is stopped) |

Each is a prompt you typed to Claude Code, a commit no prompt made (one built in Lovable, a hand edit) by its subject, or what you haven't committed yet (**Not committed yet**), under whoever made it, with how many pages look different after it (**4 visual**) and how many things changed behind them (**2 logic**). Halfway is counted in changes, not in days. An app with fewer than five changes has fewer rows.

An edit shows as soon as it is saved, whoever made it: a prompt's own, through Claude Code's edit tools or, with `vibegarden init`'s hook, the shell; anything else (a hand edit, another agent, a sync) under **Not committed yet**, until it is committed.

- **Click a change's date** to see the tree as that change left the app, from its pages before and after too.
- **Click its card**, anywhere on it, to see every page it changed before and after, one under another, in the tree's place. The card is filled while they are shown. Click it again, or the arrow over the list, to go back to the tree, which stays at the version it was at.
- **Click a page** over them to see that page alone before and after, with what changed outlined, and again for all of them. A page with something changed behind it has a second button, on the **Logic** line, and **Behind the scenes** there shows only what changed on none of them; click it again for the pages. A page that looks the same has no pictures, only the lines that say what changed behind it, and isn't counted as visual. Nor is one whose versions can’t be opened here.
- **Edits you pinned** with **Edit page** and sent to an open Claude Code session stand over their page in your own words, with what was **Seen on the page** on that part, and the rest under **Also changed**. Words with nothing under them mean that nothing was seen there, not that it wasn't done.
- **Click its count of logic** and the card also turns over to the rules, migrations and code behind the pages it changed, a line each in plain words. Again turns it back.
- **Point at a change's time** for its commit's number, which opens the commit, where the repository is on GitHub, GitLab or Bitbucket.
- **One still on its way says Building.** Click it and it goes next.
- **The five hold still, and what you make next is added.** Once all five are ready they are never picked again. Every prompt, commit or uncommitted edit made after that which touches a page is added at the foot as the new **Live**, and none leaves. One of those that looks the same before and after is left out; your own prompts stay. Changes to tests, docs or tooling alone are never listed. Until the five are ready, one that turns out to look the same gives its place to a change close by, the one whose code changed most of what a page shows.

A box at the foot takes your next prompt, and **Send** hands it to your coding agent, in beta ([where it goes](send.md#send-to-your-agent)).

**Timeline**, in the bar over the list, opens the same prompts and changes as a timeline, a line or two each, in a panel of its own over the list.

### The changes in between

Once the five are ready, a row between two of them says how many others stand there: **12 changes between**. Click the row to see each of them under its day, in a dotted outline: nothing of it is built yet. One change alone stands there like that with no row. **Click one to build its day**: for each change of that day in the row, its before and after, its logic and the tree as it left the app, the same as the five. **Build**, where the date is while you point at a day, does the same, and **Build all** builds every change in that row. Each can take a minute or more, and says **Building** meanwhile; they are built one at a time, the one you clicked first. Once a change is in, click it to open it. They stay in the list, also after a restart. One that looks the same before and after, or can't be opened, stays too and says so, with nothing to click.

Nothing is built to say what their code does. Once the five are ready the garden reads the code of every change in between, and each one whose logic changed stands in the list as a card of its own, with the rest folded on either side of it. Click the card to open its logic, such as “Name max length: 40 → 80”. **Find visual changes** over it then looks for what changed on its pages, and the card says what it found: **1 visual**, or **No visible changes**. A change to who gets in (a sign-in, a role or a permission, or a database rule on who can read or change something) is on its card without opening it: “User role checked: admin → none”. Some logic is missed, so a change that stays folded may still have changed some.

Changes to tests, docs or tooling alone aren't among them, nor any already found to look the same. A saved file has none: building one needs your dev server.

### The branch you are on

On a branch with two commits or more of its own, a card at the foot of the list shows all of it as one change: **This branch**, its name and how many commits it is. Before is where it left your main branch, after is its last commit, so something you changed three times is one change, and something put in and taken out again is none. It comes by itself and follows each new commit. What isn't committed yet isn't in it.

Main is the branch `origin` calls its own, else `main` or `master`. It is taken as you last fetched it, so the card shows what a pull request would: commits on your own `main` that aren't pushed yet count as the branch's. The garden fetches nothing. A branch of more than 200 commits has no card.

## What changed, in lines

Over the two pages the garden says what changed, in lines: “Button “Later” added”, “Title larger, 18 → 24 px”, “Start” → “Try it free”, each under the part of the page it is in. Click a line to go to it. The lines come from comparing the two pages, part by part; no model writes them.

Some changes show on no page: an upload limit, a field that is now required, where a link leads. The garden reads those from the code of both revisions and says them as “From the code: Max upload size: 10 MB → 100 MB”, on the pages that use that code. It reads JavaScript and TypeScript, and leaves out what it can’t tell for sure.

A change that adds a database migration (in `supabase/migrations`, `prisma/migrations` or `drizzle`) is said the same way, “From the migrations”: one line for each new statement, such as “Projects: who can read: signed-in people: their own → signed-in people: their own and admins” or “Projects: “name”: optional → required”. Supabase’s lines go on the pages whose code uses that table, function or file bucket. Statements it can’t say are counted as not read, never left out. Nothing asks the database, so a change made in Supabase’s dashboard isn’t seen. The SQL reader (PostgreSQL’s own parser, about 2 MB) is installed by `vibegarden init`; a garden in your dev server never installs it itself, and says a change’s migrations couldn’t be read until it is there.

### From your agent’s note

The code alone doesn't always say what a change means. So `vibegarden init` leaves a short note in the file your coding agent reads its instructions from (`AGENTS.md`, and `CLAUDE.md`, `replit.md` or `.bolt/prompt`), asking it to write down each change that does or shows something else, in `.vibegarden/changes/`: one small file for each change, committed with it. Its lines stand under **From your agent’s note**, on the card and over the two pages.

- **It is the agent's word.** The garden checks that the code a line names is in what the change added or took out, and leaves the line out where it isn't. It can't check that the line describes that code rightly, which is why it says whose line it is.
- **It adds to what the garden finds.** The lines from the code are there with a note or without one. What both say is said once, or counted once.
- **Nothing makes the agent do it.** A change with no note, one from before the note or a hand edit, is read from the code alone.
- **It may leave steps for what only a click shows,** such as a dialog. The garden plays them in its copies of the two versions, never in your running app or with your sign-in, and shows the page after each step where the two differ. Requests that may save are stopped. An app that saves on a plain page load (a GET) could still do so, as it could when its pages are opened.
- **Your git has to keep the files.** Where it ignores `.vibegarden/`, `init` says so, and Changes can’t show them.

### In your agent’s chat

The same note asks your agent, once it has changed how a page looks, to run `npx vibegarden shots` and show you the before and after in its chat: three pages at most, sent as files where your agent can send them, else as links.

- **Your dev server has to be running**, with the garden in it or beside it. The command waits 20 seconds at most; a comparison that takes longer is in the garden when it is done.
- **Pages opened with your own sign-in are never among them.** Their pictures stay in the garden. A page opened as a visitor or with a demo login may be sent, and your agent may send it through its own service, so it can leave your computer.
- **Nothing makes the agent do it.** Without it you still have the garden, and in Claude Code the link.
- The files are in `~/.vibegarden/<repo>/shots-in-chat/`, for a week.

If your agent opens a pull request, the note asks it to list in the description which pages look different and what the app does differently, in words.

`"shots": false` in your [settings](settings.md#the-settings-file) turns the pictures off. Run `vibegarden init` again after that, and it takes that step and its rule out.

### What you asked for

The same note asks your agent to write down, before it starts, what it understood you to ask for. Open the change, and each of those lines stands under **As your agent understood it**, below your own words, with what the garden found for it:

- **Seen on the page**: the browser saw that difference on that part. The line it saw is under it.
- **In the code**: the value or the words you asked for are in the code your agent added for it, and were not in what they replaced.
- **Now 24 px, not 28 px**, or **Asked to stay. Now 25 MB**: what was found is something else.
- **Your agent says so**: the garden has only your agent's own line for it. This is the most common one.
- **This page looks the same**, or **Couldn’t be checked**. Neither means that it wasn’t done: a change may show only after a click, on a phone, or in code the garden can’t read.

A number or a quoted text that isn’t in your prompt is left off these lines, since it is your agent’s own choice. Everything else that changed stands under **Also changed**.

These lines are close to your prompt, so they are not committed: they stay in `.vibegarden/asked/`, which `vibegarden init` has git ignore. In another copy of the repository, and in most app builders, a change has none.

`"changes": "deterministic"` in your [settings](settings.md#the-settings-file) turns both off: the garden leaves the notes aside, and the next `vibegarden init` takes its own out of your agent's files. Vibegarden calls no model either way: the notes are your own agent's.

### Pages that came or went

A page that a change added or removed says **New** or **Removed**, and opens beside an empty frame, or in Morph comes out of nothing or fades into it. That comes from the routes of both revisions, never from how a page failed to open.

Where several pages of a change showed the same content, such as one screen asking for a setting before any page opens, they stand once, as “/docs/*” where they are all the changed pages under that address, or else under all their names. Menus around the content don’t count; a different heading, dialog or listed change keeps a page apart.

## An open page's changes

Open a page and the list is those of the changes shown that touched it, the newest at the foot, and **Live**, the page as it is now. Click one to see the page before and after it, the same view as from the tree. A page none of them touched says “No changes to this page among the ones shown.” The commits between are not listed: nothing has compared them, so each would have to start an old version of your app first.

## The app at a change

Click a change's date, on the line under the tree or in Changes, and the garden shows the app as that change left it: the pages it had then, with their pictures. **Live** goes back. A scroll never changes the tree: over it, it zooms. It only looks: your app and its files stay as they are. Every change listed is on the line, the five from the past and those made since, with **Live** last. The second change of a day shows its time, and where there are too many to write every date, point at a dot to see its own.

- What you were looking at stays until the change you clicked is ready. One that can't be built says why.
- A prompt's work is shown as of the commit it landed in.
- A signed-in user's pages are on a past tree with no picture.
- The trees are kept in the output folder, where a version nobody has opened for a day goes once there are more than 90. `VIBEGARDEN_WARM_PICTURES=0` makes one only when you click its change. In an app builder's preview that is always so.

## How the garden compares

The local garden opens each changed page at both revisions, works out where they differ and keeps the result, so a comparison opens at once.

- **The latest first, beside the tree.** The latest change is compared in every journey while the garden takes the tree's pictures. Once both are done it makes the other four ready, 2, 3, 4 and then 5, each one's before and after and then its tree. Every page of each is compared, the likeliest to show something first, so a page is counted as visual only once its before and after is kept. A change made after the five is compared the same way as it lands.
- **Kept.** What was made is used again when the garden restarts, and a new change is the only one it makes ready.
- **The likeliest page first.** A change’s rules are read before its pages are compared, and its pages are taken with the likeliest to show something first.
- **By version.** It opens each revision it needs once, with every page any change wants of it, in a copy of the app that stays running.
- **As Visitor where it is the same.** A user who sees what a visitor sees (no sign-in, no demo login that gets in) is compared only on their own pages.
- **Signed-in pages** open with a demo login made from that version's code, showing none of your data. On Supabase their lists have the same few sample rows on both sides, so a change to a card or a table row shows. A version that still stops at a sign-in opens with the one the garden has saved, or offers **Sign in**; once you have signed in, every change that stopped there opens again.
- **A deadline.** A comparison has a minute and a half: past that it says “Opening both versions took too long, so the garden stopped.”, with **Try again**. After three changes in a row that take too long the garden stops comparing ahead. Where another garden on the same app already compares, a change says “4 pages”, each compared when you open it.
- **Tried again.** One of the changes shown that took too long or failed is compared twice more, after the rest. Until then it says Building. Given up on, its pages aren't counted.
- A history that couldn’t be read says so at the top of the list, with **Try again**.

## Old versions' packages

A revision that used other packages than those installed now needs them to run.

- Where its change left its packages alone, it runs on those installed now, or on a set the garden installed for another version, as long as they are in every range its `package.json` asks for (test, lint and type tools aside). Its page says “This version’s packages may differ from the ones it ran with.”
- Otherwise its own are installed from its lockfile into the output folder (`packages/`), one set at a time while the other revisions are compared, and its revisions are compared once they are in; for a change you open that the garden didn't compare by itself, when you open it. Where the lockfile is out of step with its `package.json`, they are installed from `package.json` instead, and the page says the same line.
- This downloads from your registry, makes that first open slower and never runs a package’s install scripts. The newest few sets are kept for next time, as long as they take no more than 2 GB of the output folder together (pnpm’s, linked from its store, take little of their own); past that, or unused for two weeks, the one used longest ago goes, and never one a garden is using. The summary says how much they take: “Old versions’ packages: 1.2 GB, cleared past 2 GB”.
- `VIBEGARDEN_OLD_PACKAGES=0` turns it off. A page on either side of such a revision then says it has no before and after, unless the change added or removed a page that opens without them.

## Where the prompts come from

The prompts come from Claude Code's sessions on this computer (`~/.claude/projects/`). Claude Code deletes old sessions after a month, so Vibegarden keeps its own copy of what it uses in the output folder (`changes/`), and the history is built again the same way every time from that copy and git. Prompts never leave your computer, and a builder's preview reads none.

It does this for whoever ran `vibegarden init`. Anyone else is [asked first](settings.md#what-is-yours-is-asked-for-first). With it off, the commits are still listed.

## Behaviour

**Behaviour** under a change replays examples you name in your settings, before and after. See [behaviour before and after](behaviour.md).
