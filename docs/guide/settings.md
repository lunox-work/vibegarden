# The picture browser and your settings

What the browser that takes the pictures does, what it installs, and what you can set in the app's `.vibegarden/tests.json`.

## The picture browser

The browser that takes the pictures runs at 1280 × 800 in UTC, en-US, light colour scheme, with reduced motion. Tablet (768 px) and phone (390 px) are the live frame's: your app laid out at that width in a browser window, not phone emulation, so the page's own breakpoints and code decide the layout. Without a running app, those sizes say to start it.

It can't save data: anything but a GET, HEAD or OPTIONS request to a local address, the app's or its API's on another port, is stopped in the browser, and so is one to your app's own Supabase, or to a host in `writeHosts` below.

### What it installs, and where

The first command that needs a browser on a machine (`vibegarden init`, a bare `vibegarden` at a terminal, else the first `signin`) installs Playwright, and Chromium when there is no Chrome, into `~/.vibegarden/.runtime` (once, about a minute). Pictures are taken headless, so only Chromium's headless shell is fetched, the smaller download; the sign-in window is your own Chrome. A long install says "Still installing…" every ten seconds and is stopped after five minutes. Agent requests to Lovable and Replit install their client the same way. For an app with database migrations, `vibegarden init` installs the SQL reader (PostgreSQL’s own parser, about 2 MB) the same way; a garden in your dev server never installs it itself. An app that has Playwright among its own packages, with vibegarden installed beside it, uses that one instead.

## The settings file

An app with a hosted backend other than its own Supabase names it in `.vibegarden/tests.json` in the app's folder, so saves there are stopped too:

```json
{ "version": 1, "settings": { "writeHosts": ["abc.supabase.co"], "reads": ["POST /auth/v1/token"], "timezone": "Asia/Jakarta", "locale": "id-ID" } }
```

| Setting | What it does |
|---|---|
| `writeHosts` | Hosts whose saves are dropped |
| `reads` | Requests that read through POST and may pass (`"POST /graphql"`, `"/api/**"`, or a Supabase function that only reads: `"POST /rest/v1/rpc/search_items"`), in the garden’s pictures and in before and after. A GraphQL mutation is dropped even at an address named here |
| `changes` | `"agent"`, the default: Changes shows [your coding agent's notes](changes.md#from-your-agents-note) beside what the code says. `"deterministic"`: the code alone |
| `shots` | `false`: your coding agent isn't asked to show you [the before and after in its chat](changes.md#in-your-agents-chat), and the command for it gives none |
| `timezone`, `locale` | The browser's time zone and language, in place of UTC and en-US |
| `devSignin` | Each user's sign-in for development, below |
| `behavior` | Named examples to compare before and after: [behaviour](behaviour.md) |

Vibegarden reads only `settings` from that file and never writes to it. A value it can't use is left out, and the summary and the garden say so ("Setting not used: …").

### Your app can sign in by itself

Where your app has a sign-in for development only (an address that signs in a test user, or a cookie it takes in development), set it for each user in the same file, and the garden pictures their pages with no one signing in:

```json
{ "version": 1, "settings": { "devSignin": { "member": { "open": "/dev/sign-in?as=member" }, "admin": { "cookie": "dev_user", "value": "admin@example.test" } } } }
```

`open` is a path on your app, opened in the garden's own browser on this machine; `cookie` is set on your app's address. Never a password: the garden fills in no form and makes no account. It is tried after a saved sign-in and kept only when it shows that user more than a visitor sees, and the app doesn't say it is someone else; one that doesn't get in isn't tried again until you change it. Its pages count as seen, like any sign-in's. Only `tests.json` is read for it, never a file an agent wrote.

## What is yours is asked for first

Two things of yours make the garden better, and both stay on your computer:

| | What it does |
|---|---|
| **Save my Claude Code prompts** | Copies your prompts, commands and edits for this app into the output folder, to show what you asked for beside each change |
| **Use my .env files in older versions** | Before and after runs older versions of the app. Some of their pages don't open without your keys |

If you ran `vibegarden init`, both are on, and `init` says so. If you have Vibegarden because the repository does, or you ran it with `--no-init`, both are off until you turn each one on: the garden asks once, over the list of changes. An older version run without your `.env` files says so under its before and after.

To change either later: **Privacy**, in the menu under the app's name. Your answer is kept on your computer, never in the repository. Prompts saved before you turned it off stay in the output folder, unseen, until you delete it.

Edits you haven't committed are saved to the output folder either way, so they can show in Changes.

## Switches

| Variable | Effect |
|---|---|
| `VIBEGARDEN_AGENTS=1` | Turn on **Ask an agent** in a live garden ([how](send.md#ask-an-agent-from-the-garden)) |
| `VIBEGARDEN_PICTURES=0` | A live garden takes no pictures of its own |
| `VIBEGARDEN_HOOK=0` | The Claude Code hooks do nothing ([init](init.md#the-line-in-claude-code)) |
| `VIBEGARDEN_BORROW=0` | Never take a copy of your browser's own sign-in ([sign-in](sign-in.md#your-browsers-own-sign-in)) |
| `VIBEGARDEN_SKETCH=0` | No demo logins ([sign-in](sign-in.md#a-demo-login)) |
| `VIBEGARDEN_OLD_PACKAGES=0` | Never install an old version's own packages ([changes](changes.md#old-versions-packages)) |
| `VIBEGARDEN_WARM_PICTURES=0` | Don't make the trees of the older changes ready by itself: one is made when you click its change ([changes](changes.md#the-app-at-a-change)) |
| `VIBEGARDEN_PROMPTS=0` or `1` | Never, or always, save Claude Code's prompts, whatever [Privacy](#what-is-yours-is-asked-for-first) says; the commits are listed either way |
| `VIBEGARDEN_OLD_ENV=0` or `1` | Never, or always, run older versions with your `.env` files, whatever Privacy says |
