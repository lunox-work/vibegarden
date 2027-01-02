# Changelog

What changed in each release of the [`vibegarden`](https://www.npmjs.com/package/vibegarden) package, newest first. Dates are when the version reached npm. A release is a version bump merged to `main` ([how](docs/development.md#release)).

## 0.6.24 (2027-01-02)

- **Changes shows what every change did to your app's logic, not only the newest five.** Each one whose logic changed has a card of its own in the list, such as "2 logic". Click it to read them, and **Find visual changes** looks for what changed on its pages. Some logic is missed, and a line can be wrong.
- **The branch you are on is one change.** On a branch with two commits or more of its own, **This branch** is at the foot of Changes: every page before and after, and its logic, as a pull request would have them.
- **Build the changes in between by the day, or a whole row at once.** They are cards in a dotted outline now. Click one to build its day, or **Build all** for the row. A card opens once it is built and has something to show.
- **Fixed: a change that hadn't been compared yet said it changed no pages.** It says it isn't compared yet.
- **On Next.js, `vibegarden init` changes one file of your app's own: `next.config`.** It no longer adds a route, or lines to your root layout or `_document`. Where it can't wrap your config it sets up as before.
- An app already set up keeps working and is left as it is. To turn the bubble off in a new one, take `{ bubble: true }` out of `next.config`.

## 0.6.23 (2027-01-01)

- **Anyone who gets Vibegarden with a repository is asked before it uses what is theirs.** It no longer saves their Claude Code prompts, or runs older versions with their `.env` files, until they turn each one on. The same goes for `--no-init`. The garden asks once, and **Privacy**, in the menu under the app's name, changes it later.
- **If you ran `vibegarden init`, nothing changes:** both stay on, and `init` now says so. If you set yours up before 0.6.13, you are asked once too.
- A before and after made without your `.env` files says so.
- `VIBEGARDEN_PROMPTS=1` and the new `VIBEGARDEN_OLD_ENV` (`1` or `0`) decide it for every app.

## 0.6.22 (2026-12-31)

- **Before and after opens in many more apps.** We ran it on about 30 open source projects and fixed what stopped it:
  - Next.js 16 apps whose dev script has `--turbopack` or `--turbo`
  - apps served under a path of their own (`/docs`), Astro's `base` among them, and sites that only answer with a slash at the end
  - monorepos where a version had other packages. Its whole workspace is installed, only when you open that before and after
  - Nuxt apps
  - apps on Cloudflare's Vite plugin whose dev server got stuck
- **Fixed: `vibegarden init` stopped `next build` in a Next.js app with `cacheComponents`.** If it set yours up, run `npx vibegarden@latest init` again: it mends the route.
- **Fixed: pages were mixed up in an app that hides the language in its addresses** (next-intl's `localePrefix`). The home page could show the calendar.
- **Fixed: a before and after could show another version's data** in an app that keeps it in a SQLite file git ignores, so pages looked changed that weren't. Each version starts from a copy of your data now, and yours is never touched.
- **More pages are found:** React Router pages loaded lazily inside a loading wrapper, and those of an app that reads its route from the address's hash itself.
- **Pictures are closer to the page.** An open dialog is on top, icons keep the colour of their place, a link inside a link stays where it is, and fonts are there in Nuxt. Astro's, Nuxt's and Vue's own dev toolbars are left out.
- **See the before and after of a change between two of the newest five.** Once those are ready, a row between them in Changes says how many others there are: open it and click one.
- With no browser on your computer to take pictures with, the garden says so, and which command brings one.
- On a busy computer, a page is no longer pictured as if it had given up on a slow answer.
- Before and afters you already have are made again, once.

## 0.6.21 (2026-12-30)

- **Your coding agent shows you the before and after in its own chat.** Once it has changed how a page looks, it runs `npx vibegarden shots` and shows you up to three pages, as files or links to them. Your dev server has to be running, with the garden in it or beside it. Pages opened with your own sign-in are never among them ([how](docs/guide/changes.md#in-your-agents-chat)). `"shots": false` in your settings turns it off. Run `vibegarden init` once more in an app already set up to get it: it adds one rule to `.claude/settings.json`, so Claude Code can run that command without asking.
- **The skill no longer sends your agent to your app's environment files.** To name the backend whose saves should be stopped, it asks you instead.
- The README says how to look without changing your files, how long the first before and after takes, and what is planned next.

## 0.6.20 (2026-12-28)

- **Your agent's note tells you more of what a change did besides what you asked for.** The note `vibegarden init` writes for your coding agent now asks it to read its whole change again before it says what it did. In our tests on new requests it told 83% of the logic changes that matter, up from 70%, and a turn took about 14% longer. It still rarely spots a bug it made. Run `vibegarden init` once more in an app already set up to get it.
- **Logic changes are easier to read, and show no code.** Each one is a row of its own in plain words: what changed on the left, what it does now beside it. A line that is on several pages of a change stands once, with how many it is on.
- **A change to a menu or header shows on every page that has it.** In TanStack it showed on the home page alone, and in Next.js, SvelteKit and Nuxt on none. In Nuxt, one the layout uses without importing it by name is still missed.
- **In Morph, you can point at a small change while the page is turning.** Its line lights up, as it does on the two pages.

## 0.6.19 (2026-12-28)

- **Lists on signed-in pages have something in them.** Where a demo login opens your app through a private copy with a Postgres or SQLite database of its own, that database now has a few made-up rows for the made-up person and their team. So a change to a card or a table row shows in before and after, where an empty list looked the same on both sides, and a record's own page can open from its list. The page says “with sample data and none of yours”. Your own database is never given any, and a page that breaks on a made-up row opens with its lists empty.
- **Fixed: in some apps the demo login's made-up person never got into the private copy's database,** so pages that look the person up stayed shut.
- **Fewer wrong lines under Logic change.** A tRPC procedure that checks who is asking in its own code is no longer said to be open to anyone, one that was only renamed is no longer called new, and an address asked another way is no longer news. The shape an AI model answers in is no longer read as a form.
- **Fixed: a long sentence in your agent's note was cut in the middle of a word.** It ends at a word now.
- Signed-in pages a private copy pictured before are taken again, once.

## 0.6.18 (2026-12-27)

- **In a monorepo, a change to a shared package shows on the pages that use it.** Change the button in `packages/ui` and Changes lists it on each page of your app that draws it, with that page's date, history, and before and after. It works through any number of packages, and there is nothing to set up. Commits that touch only another app of the repository are no longer listed.
- **Fixed: before and after in a monorepo showed today's packages on both sides,** so a change to one looked like no change at all. Each side now runs on the packages as they were. One served from built files that git ignores (`dist`) still looks the same on both.
- **Web components are in before and after.** What a page shows with them (Shoelace, Lit, your own) was missing from both pictures, and an app made only of them counted as a blank page.
- **Fixed: Changes never finished on some large apps.** A file of translations the app imported was read as code; on an app of 110 pages that took over 50 seconds, and takes 2 now.
- **Fixed: on a slow computer, a sign-in done quickly in the garden's window could go unseen.**
- Before and after pictures you already have are taken again, once.

## 0.6.17 (2026-12-27)

- **What you asked for, beside what changed.** Pin an edit on a part of a page with **Edit page** and send it to the Claude Code session you have open: the change it led to shows your own words, with what was seen to change on that part under them, and the rest under **Also changed**. Where nothing was seen there, it shows your words alone.
- **What your agent understood, held against what it did.** Your coding agent writes down what you asked for before it starts, and Changes shows each line under **As your agent understood it** with what the garden found for it: **Seen on the page**, **In the code**, “Now 24 px, not 28 px”, **Your agent says so**, or that it couldn’t be checked. What you asked for stays on your computer: `vibegarden init` adds a `.vibegarden/.gitignore` that keeps those files out of git. Run it once more in an app that has Vibegarden already.
- **Fixed: a prompt sent from the garden had no before and after.** Its change was put with the last prompt typed in Claude Code, and it said that Claude Code kept no copy of the file. Changes Claude Code still has the session of are put right by themselves.
- **Fixed: in an app indented with tabs, the latest prompt had no before and after,** and earlier ones could hold what was changed by hand since.

## 0.6.16 (2026-12-27)

- **Your coding agent writes down what it changes.** `vibegarden init` leaves a short note in `AGENTS.md` (and for Claude Code, Replit and Bolt where they look) that asks for a small file with each change, and **Changes** shows its lines under **From your agent’s note**, beside what the garden finds in the code by itself. A line whose code isn't in the change is left out. In a monorepo the note is in the app's folder, and a line at the repository's top leads to it. It holds for changes made from now on: run `vibegarden init` again in an app that has Vibegarden. `"changes": "deterministic"` in your settings goes by the code alone.
- **A logic change says who it is for, and on what,** where the code says so: “Submit project, for signed-in people: now also saves “verified””, “Editor, on pressing “Save”: can now send to /api/notes”, “Max upload size, for people on Free: 100 MB → 20 MB”. Where the code doesn't settle it, the line is as it was.
- **No two pictures of the same page.** Where a change is only in the code behind a page, Changes shows what changed in lines, each with the pages it is on, and no before and after that look alike.
- **Before and after of what only a click shows:** where a change is in a dialog, an error or a second step, your coding agent may add the steps to its note. The garden plays them in its copies of both versions, never in your running app or with your sign-in, and shows the page after each step that differs.
- **Chinese New Year has a tree of its own:** a plum in flower, its trunk winding and its crown swept to one side, with a red pocket marked 福 for each page and a gold ingot for each group of helper pages. It comes by itself two weeks before the day and stays until the Lantern Festival. Its lantern switch stands beside the Christmas star from December, so you can have either.
- **The tree turns from one season's into another's** instead of swapping halfway: a fir rises out of the leaves from the foot up, leaves close and open again as blossom, and nodes, presents and ingots shrink away and grow in. Switch back on the way and it turns back from where it is.
- **Helper pages dress for the season too:** open a present and its pages stand on small firs, each with a star, lights and silver baubles; open an ingot and they are small plums in flower, hung with red pockets.
- Each Christmas present is turned its own way on the grass.
- **A two-finger swipe goes back again:** swiping sideways on a trackpad is the browser's back and forward, instead of sliding the tree. Drag the tree to move it; pinch or scroll to zoom.
- **A change's card counts what it changed:** "4 visual" for pages that look different, "2 logic" for rules, migrations and the code behind the pages. The count of logic turns the card over, in place of pointing at the time. A click anywhere else on the card opens its pages before and after, and its date puts the tree at that change.
- Over a before and after, each page with a logic change has a button of its own, and **Behind the scenes** has what changed on no page. The heading **Backend** is now **Logic change**.
- **Every place that looks different says why:** "Looks different here" is gone. A very small one is shown five times larger beside its place.
- One cause is said once. What a wider sidebar or a new layout only moved along is no longer listed, and the same change on several cards is one line.
- **Tables are read by their columns:** "Column “Phone” added", "Column “Role” moved left", "Rows shorter, 43 → 27 px" or "8 rows replaced by others", in place of a line for each cell. What only follows from a change (a form in the middle that grew, a list scrolled out of view, a border under all but the last row) is no longer listed.
- **What changed is said more exactly:** a new field in a form with labels inside its fields (Vuetify, Material UI), another icon where icons are cut out by a mask, "Fields now 3 in a row, was 2", buttons that went to the other side, an icon that went beside its title, and what "restyled" means.
- **Lines name what they are about:** an icon by its link, button or card, two or three new things by their names, and a date format changed everywhere once, "and 4 more like it". Icons written as words (Material Symbols) are read as icons.
- **Before and after open on more apps:** Astro, React Router's and Remix's own dev command, and a dev script that sets its environment first (`PORT=3000`, `cross-env`, `dotenv`). SvelteKit pages run their own code there. Imports by a `baseUrl` or by an alias in the Vite config are followed. A data file of the public folder that a page asks for by its address (`/data/faqs.json`) counts as that page's.
- **Next.js before and after are about twice as fast** once the first has opened: the old version's dev server is kept for the next one.
- **One thing is one line.** A label and its list, or words and their icon, are told together, and what only follows from a change (a longer page, words that wrap, a row with one fewer in it) is left out.
- **A change is placed by the right name:** no longer by the headline of the page's first section or the first row of a list. Icons of Font Awesome, PrimeIcons and Bootstrap Icons are read as icons.
- A column whose heading was reworded is no longer "removed" and "added", and "Redesigned" is said only where the lines would be many.
- Words an animation fades in, or shows as they are scrolled to, are waited for, also where a section shows only once it is well inside the window. They were empty on one side.
- Before and after stand as the page does: form fields one below another in Ant Design, and the space under a list or a card that some pages lost.
- A page is no longer frozen before all of its own code is in. One side came out empty, and the whole page was said to be new.
- Before and after work on a Next.js 15 app whose dev script says `--turbopack`, where every old version stopped before it opened.
- More rules are read: roles, sign-ins, required fields, limits by plan, what sorts or cuts a list, and who a button is shown to.
- More is said of the code behind the pages (tRPC's procedures, a webhook's events, an email sent, a file renamed or moved) and of migrations (defaults, foreign keys, unique columns, scheduled jobs removed). Tidying the code says nothing.
- **Logic changes say what changed, more often and more truly:** whose rows a query now reads, how many and in what order, what it newly saves, what an API now stops for or asks first, what a part of a page can newly do (take a picture, search a list, ask an AI model), the settings and form fields newly asked for, and scripts inside Vue, Svelte and Astro files. Fewer lines say only “changed”, and fewer claim what isn't so.
- **More kinds of logic change have a line:** who may do what under Firestore’s and Storage’s access rules, the buttons and fields a part newly has, by their words (Vue and Svelte too), what works only for those who pay or shows only to signed-out people, a list no longer cut short, Convex’s functions, SQL written as text, and numbers with a name of their own (“Days back: 60 → 30”). A new check before pages open says that it asks people to sign in, and where not.
- **A button says where it leads:** a press, a form or a field is followed through hooks, stores and the app’s own API to what it saves, sends or opens (“pressing it can now open the login modal”, “now has the button “Accept”, to change appointments”). The same result reached another way says nothing.
- **More plain changes have a line:** what a list is sorted by, a list that now loads a page at a time, the choices somebody picks from (“Gender choices: Man, Woman → Male, Woman”), what a form checks before it goes on, a value sent as something else, where a new part links to, and columns of Mongoose and Convex models.
- **In a monorepo, the server beside the app is read:** a change that touched the app and its server or data package says what it did in both. Routes are named by their whole address (`/projects/:id/tickets`, not `/:id/tickets`).
- A file full of commented-out code no longer freezes the garden as it reads what a change did.
- The pages of an app that writes JSX in plain `.js` files (Create React App) are read from its routes, not guessed.
- A change inside a closed menu, a select's choices or a stylesheet another one takes in is no longer missed.

## 0.6.15 (2026-12-24)

- `npx vibegarden init` no longer breaks `next build` on a static Next.js site (`output: "export"`). Such a site gets no route file: the dev server serves `/vibegarden` without one. If 0.6.13 or 0.6.14 set yours up, run `npx vibegarden@latest init` again: it takes the route out.
- **Changes** has five changes: the latest, the first and three between. Click one to see every page it changed before and after, one under another, or a page of it to see that page alone. The card stays filled while its pages are shown. On a new install the tree and the latest change are made ready side by side, then the other four one after another. A change that shows nothing gives its place to one close by, whose code changed most of what a page shows. A scroll over the tree zooms again and never changes the day. The list no longer reads back through older changes, and its days are no longer buttons.
- **The line under the tree has a date for every change in the list**, with **Live** last: click one to see the app as that change left it. A second change on one day shows its time, and where the dates don't all fit, point at a dot to read its own.
- **Logic changes.** Point at a change's time and its card turns over to the rules, migrations and backend code it changed, each line opening on its code. The icon beside it opens the commit in a new tab.
- Once all five are ready they stay for good. A prompt or commit made after that is added at the foot of the list, and none leaves.
- Every page of a change in the list is compared ahead, and is a button only once its before and after is ready, so a click no longer waits at "Opening both versions…". This makes a first run longer: all five were ready in about 5 minutes on our test app, from about 3 and a half.
- An open page lists only the changes in the list with something to show on it, in place of every commit that ever touched it, and marks the version of the page you are looking at. The change that removed a page is in that page's list.
- **At Christmas, pages are baubles and helper pages are presents.** Each page hangs from its bough as a bauble that grows as you come closer. The helper pages of each group wait under the tree in one present: click it to unwrap it. The fir's boughs climb, with their ends turned up.
- A change's page buttons keep the same order whichever page is open, its place on the line no longer shows a number, and a focus ring shows for the keyboard only.
- In **Changes**, one of the three between whose code changed next to nothing of what a page shows gives its place at once to a far bigger change close by, where both of its versions were started to find nothing.
- A before and after no longer goes missing on a Tailwind 4 app where one version has an icon the other doesn't: the old version was said to show an error from the dev server.
- An old version of a TypeScript app no longer waits up to 8 seconds, and starts its dev server again, where a change touched a file of types alone.
- Before and after work on a TanStack Start app that runs on Nitro with Vite 8, where every page of an old version failed. An old version no longer writes into the running app's `node_modules/.nitro`.
- Before and after work on a Next.js app whose address leaves out its first language (next-intl's "as-needed"), where an old version sent every page round in circles.
- An old version whose `package-lock.json` is far out of step with its `package.json` is opened with packages installed from its `package.json`, in place of saying they couldn't be installed.
- A page whose address is found in the code, and that a busy app was too slow to open, is tried once more, in place of being left with no address. The latest change is compared again once such a page has its address.
- A before and after is drawn in the app's own font where that comes from Google Fonts or another site. Its text was measured in one font and drawn in another, so words ran on to a second line.
- Before and after work on a Next.js app whose `postcss.config.js` says `export default`, where every page of an old version failed.
- A page of an old Next.js version that its dev server is still building is waited for, in place of being given up after two short tries.
- A page of an old version whose server answers with an error says so, in place of "The browser couldn’t open this page."
- Where none of a change's first few pages can be opened, the rest wait for a click, in place of minutes spent on each.
- An old version of an app that uses Tabler's icons opens in a fraction of the time: each of its pages asked for thousands of icon files.
- An old version whose `pnpm-lock.yaml` today's pnpm no longer reads is opened with packages installed from its `package.json`, in place of saying it can't be built.
- A table in a before and after keeps its column widths and the space between its cells, where a column could fall to nothing and its text lie over the next. Kept pages are made again once.
- A page that couldn't be opened in a change is tried twice more by itself, then left off the change, in place of "No visible changes". A date whose version can't be built says so and stays where it was.
- A change whose version couldn't be built is tried again when you click its date. One you leave while it is being built and come back to is shown once it is ready.
- A long maker's name in **Changes** no longer pushes out the change's day.
- The garden stops the old versions it ran five minutes after their last use, in place of thirty.
- Such a line says what the change does where the code settles it: "can now answer “sign in first” (401)", "can now delete from projects", "can now contact api.resend.com", "Team “cents”: 1200 → 1500", "now runs before /settings". The Claude Code line says the same. A new column in Prisma's schema or Drizzle's tables is named, and so is a first limit on a form's field ("Notes max length: none → 500").
- The code shown beside a change never carries a key or a setting's value: they are dots.
- What the garden saw as one account is never shown as another's: signing out and in as someone else, or doing so while the garden is off, opens every page again, where some of the first account's pages stayed.
- Opening the garden in a second browser where you aren't signed in no longer ends the sign-in taken from the first.
- After you sign in over the garden, or use this browser's sign-in, it says "Opening Member’s pages…" while it checks. A check cut short by a dev server still building the page is made once more by itself.
- The bar over a demo login's tree no longer covers its top. The sign-in opens over the tree, with nothing half behind it, and "10 pages need a sign-in" no longer runs out of the top bar while pictures are taken.
- With more than one kind of user, a demo login's count leaves out the pages that are another user's, which no sign-in as this one would open.
- An old version of an app whose settings name its SQLite file by its full path opens a copy of it too, never yours.

## 0.6.14 (2026-12-24)

- The first `npx vibegarden` you run at a terminal in a Vite or Next.js app sets it up by itself: it runs `vibegarden init` without asking, lists the files it changed and opens the garden. `--no-init` leaves the app as it is. It happens once, so an app you take Vibegarden out of stays without it, and never from a script, a pipe, CI or an app builder's shell. The skill does the same with `vibegarden init --once`.
- Before and after: it is plainer that a change can be hovered. Each line has a small outline before it, which lights with its place on the page. What changed in the code and shows on no page looks like a terminal, under **Behind the scenes** (it was "From the code") and **Backend** (it was "Behind this page").

## 0.6.13 (2026-12-24)

- **The garden says what it is on your first visit.** Light climbs the tree and a card opens out of the trunk to say this is your whole app, and through whose eyes. It then goes back into the trunk, where you can find it again. A click, a key or a scroll sends it home early.
- "Member · Signed in" has its space after the dot again, there and wherever else the garden uses one.
- **Send to your agent, in beta.** What you type under **Changes** goes into the Claude Code session you have open, in the terminal or the desktop app, and the garden says when it is done. With none open, it opens Claude Code, Codex or Cursor with the prompt filled in, or copies it. Run `npx vibegarden init` again in an app already set up, and reopen Claude Code.
- **Edit page** puts each edit in the same box, ready to send together, with **Send** over the page too. This replaces **Copy request** and **Clear notes**.
- The first changes show sooner on a busy computer. Which pages each change added or removed is read straight from git, with no copy of the app's files made for it, and the newest changes are picked together. Before, this step could hold everything up for two minutes when the computer was busy.
- Changes no longer comes up empty in an app where a page imports a stylesheet with a line starting `var(`, or holds a statement that is still being typed.
- A garden that was stopped without tidying no longer keeps the next one from comparing the newest changes ahead of time. Before, this happened when the computer gave the stopped garden's process number to another program.
- In Claude Code, a turn that changed a page, or something behind one, ends with a line that says so and links to it on the tree. `vibegarden init` adds the hook for it to `.claude/settings.json` (run it again in an app already set up), and `--no-hook` takes it out. It asks no model, says nothing to the agent and never stops an edit or a turn.
- A prompt sent while the garden is open is compared once its edits are in. Before, most were left at "No visible changes".
- Changes names the pages of an app in a folder of its repository, and puts a layout, a header round the router and the global styles on the pages they are on.
- `init` sets up a `next.config` with something spread into it, so the garden opens in a Next.js app whose middleware sends a strict Content-Security-Policy.
- A past day clicked while the garden was already fetching it ahead now gets its pictures first, like any other day picked.
- A migration with nothing to do (`SELECT 1`) no longer says a statement was not read.
- A change to the code behind the pages is always in Changes: an API route, a server action, the check before pages open, an edge function, a scheduled job, a redirect or a new setting has a line of its own with its code before and after, on the pages that use it. Before, one that no page looked different for was left out.
- Migrations written for SQLite (Drizzle, Prisma) are read, and are on the pages that use their tables; triggers, grants, renames, allowed values and changed rows have words. A statement that can't be read no longer hides the rest of its file.
- A list that was still loading is no longer named as a change: what a page asks for as its code starts is waited for before it is compared.
- A rule or an API route is on the pages that use it by name, through the app's own shared code too, not on every page that imports the file.
- Pages behind a sign-in have their before and after in Next.js apps with a SQLite file, a compiled package (better-sqlite3) or a setting that names the app's own address (`BETTER_AUTH_URL`). An old version runs on a copy of the database, never on yours.
- A sign-in made after a demo login was in use has its before and after made again as you, and a page like `/tools/:id` has one once the garden knows an address for it.
- A sign-in is no longer turned down, nor a user's pictures stopped, because the app was slow to open its pages.
- "1 page needs a sign-in" leads to a page with something to press where an old sign-in ran out, and leaves out pages no sign-in would open. A second user on a demo login can use this browser's sign-in.
- Signing in to your app as someone else opens every page again as them, with a before and after of their own. Before, pages the first account was sent away from stayed shut.
- An app that writes `signedIn` and `signedOut` in its code no longer has two users by those names.

## 0.6.12 (2026-12-23)

- The first before and after comes sooner, most of all on a busy computer: a page is compared as soon as both its sides are in, only the packages it needs are installed first, and a browser tab is ready for each page opened at once.
- From 1 December to 6 January the tree is a Christmas fir, with a star on top, small warm lights and a little snow behind it. Every page keeps its place to click, its name and its line. The people round it dress up: Santa, an elf, and the rest in winter clothes. The glowing star switch beside the sun/moon brings the usual tree back, and the choice is remembered.

## 0.6.11 (2026-12-23)

- Reads apps' code with TypeScript 6.0, the last version with the JavaScript compiler API the scan uses.
- Before and after come sooner: a page's own timers aren't sat through, the next version starts while one is being copied, the next page's tab is opened while one is still in use, and on macOS an old version's packages no longer wait to be checked again. A kept page is a sixteenth the size, so a comparison opens sooner; those already kept are made again once.
- A day in Changes opens the app as it was then: its tree and its pages' pictures, with **Live** to go back, and a reel of the days under the tree. The newest 60 past days are made ready in the background, and old versions are tidied away.
- An old version that pins pnpm 12 opens where `pnpm` is corepack's, which can't start it: its dev server is started with the pnpm its `package.json` pins.
- A garden whose port is taken moves past every port another program holds, not only those that answer, in place of stopping with "Port … is busy".
- A TanStack Start app is named by its root route's title, and shows the icon linked there. Before, it went by its folder's name (`dev-server` in Lovable), as one that still has the starter's title does.
- With the column folded away, as in Lovable's preview beside its chat, an open page's title and address no longer stand over the app's name in the bar.
- A page opened in the garden no longer flashes white as the live app takes its picture's place, and one open at a refresh comes in once, not twice.
- In a builder's preview, a signed-in user's pages on a TanStack Start app (Lovable's newer stack) are pictured with a demo login, before and after a change too.
- A demo login's made-up session no longer reaches the app's own server in a builder's preview, or on a computer for a Vite app drawn in the browser or on TanStack Start. Its cookie did before, and a server could pass it on to its backend, which refused it.
- A demo login opens apps that ask for their data in GraphQL (Apollo, urql, Hasura): each query is answered with the fields it asks for. One sent as a POST isn't passed on to the backend, unless `settings.reads` names it.
- With a demo login, a POST that `settings.reads` names is sent as a visitor's, without the made-up token.
- A GraphQL mutation is dropped even where `settings.reads` names its address, in every page the garden opens: only its queries may pass.

## 0.6.10 (2026-12-21)

- A change is no longer missed where an old version's dev server is slow to see the files it was switched to, as in Lovable: it is started again, and never pictured as the version before.
- A page of a TanStack Start or Next.js app is compared only once the app has started in it, and a window that opens on a short timer is on both sides, so neither is named as a change.
- A page made from a file imported with `?raw` follows that file's changes.
- The history's comparisons are made ahead by version, walking back until ten changes show something, rather than change by change.
- Signed-in pages get in on more apps: a sign-in kept in `sessionStorage` or IndexedDB, the person's HttpOnly session read where the garden runs inside the dev server, and sign-ins beyond Supabase, including Firebase.
- A copied sign-in is held safely: no refresh token in a copy, and the person's own page renews it.
- `/vibegarden` answers ahead of a Next.js app's middleware.
- Pages open where the app serves them, and a page named for an error, opened at its own address, counts as a page.
- Old versions run on a set of packages installed for a nearby version where that is close enough, so fewer installs.

## 0.6.9 (2026-12-19)

- The bubble's leaf shows on Lovable's TanStack Start apps.
- The skill says how to wake a builder's preview when it shows a saved build.

## 0.6.8 (2026-12-19)

- Helper scripts run with a real Node, even when the dev server runs inside another program.
- The app may pin a different `vibegarden` range than the one Vibegarden itself uses.

## 0.6.7 (2026-12-19)

- The bubble loads from Vite's own client, so every page of a Lovable app has it.

## 0.6.6 (2026-12-19)

- Old versions are written out of git's history where git refuses worktrees.
- Every sign-in try is recorded in the output folder with a reason, and `npm run signin-report` reads those records.
- A copy of the app can get a database of its own, with made-up people and their sessions, and sign the sessions it holds the secrets for.
- The garden can sign in by itself through a dev sign-in the person set up.
- A ready demo login stands in for a sign-in that ran out, and says so.

## 0.6.5 (2026-12-19)

- The garden opens when the app's own router lands on its address.

## 0.6.4

Not published to npm. Its changes came out in 0.6.5: before and after in Lovable's sandbox, and its static sites read.

## 0.6.3 (2026-12-19)

- Pictures and before and after work in a builder's preview.
- One tree is drawn whoever looks; choosing a person changes only its marks. A page that is someone else's is left off the other journeys' trees.
- Old versions are shown in warm copies: one dev server switched from version to version.
- Changes lists only what has something to show, grey until compared.
- Opening a plot sends the tree under the lawn and grows its young trees up.

## 0.6.2 (2026-12-19)

- A new layout like a modern app builder's: a top bar, a timeline, quieter colours.
- The tree is drawn right after the scan, and the garden goes live before anything is saved. Visitor's pages are pictured first.
- Before and after for a change: what changed on a page, part by part; the rules from the code before and after; behaviour examples; what a change's database migrations do.
- Signed-in pages through the browser's own sign-in, then a demo login, before asking the person to sign in.
- Each open page has its own history, and Changes filters to it.
- `init` handles more Vite and Next.js setups, and the garden follows an app that moves port.
- Releases publish to npm when a version bump reaches `main`.

## 0.6.1 (2026-12-16)

- The garden: one tree with a person round it for each user, sign-in tape on pages that need one, and fallen pages and potted saplings on the ground.
- Sign in from the garden itself, with any account, from the app's pages.
- The list of changes, with the prompts from Claude Code sessions that made them.
- Before and after for each change, and behaviour history in Changes.
- The app's name and icon on a placard beside the tree.
- Search on every tree, addresses you can share, and a trail of where you are.

## 0.6.0 (2026-12-16)

- A page opens as the live app, in a frame, at every screen size; pictures are taken at desktop size only.
- Edit page: point at a part of the running app and ask an agent to change it.
- A tree that grows in place as pages are pictured.
- Tests as leaves, replays and before and after were set aside in `stash/` to focus on pages and their changes.

0.6.0 was published by hand, four days after its version bump, so it may hold some of what is listed under 0.6.1.

## 0.1.0 to 0.5.0 (2026-12-08 to 2026-12-10)

Early releases, from before this repository's public history begins. They grew a garden of an app's pages and its tests from the repository.
