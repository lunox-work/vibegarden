# Signed-in pages

How a live garden gets in as your app's users. The [README](../../README.md#signed-in-pages) has the short version.

Visitor pages are pictured as they are. For a signed-in user's pages, sign in yourself, once per account, with the dev server running:

```sh
vibegarden signin            # a member
vibegarden signin admin      # another account, by its role name
```

| Option | Effect |
|---|---|
| `--window` | Sign in in a separate Chrome window, even where the garden could take your browser's sign-in |
| `--url <address>` | The app's address, when it isn't the one the live garden finds (local addresses only) |
| `--session-path <path>` | The session endpoint that says who is signed in (`/api/auth/get-session` by default) |

## Where you sign in

With a garden at your app's own address (after `vibegarden init`), `signin` opens the garden in your own browser. If you are signed in to your app there, that is all: the garden uses that sign-in. If not, your app's own sign-in page shows over the garden; sign in as you usually do and it closes by itself. Otherwise, and always with `--window` or for another account, a separate Chrome window opens on the app. Sign in there; Vibegarden waits up to five minutes for a session, saves it, and the garden then pictures that user's pages too. A page that sends visitors to sign in stays pending on Visitor's tree: that is the app as built, and it is opened on a signed-in user's tree.

A signed-in user's tree that has no sign-in yet, or whose sign-in ran out, has one **Sign in** button over it for the whole tree, and that user's person round the tree stands greyed out under a padlock; click them to sign in, and their colour comes back. In a live garden at your app's address it shows your app's own sign-in page over the garden, with no new window or tab: the garden types nothing, and takes the sign-in once you are in. A sign-in that leaves your app (Google's, say) can't be shown there, so one button opens it in a tab that closes by itself when you are signed in. **Use a separate window** is the Chrome window, which is also what **Sign in** opens in a garden on its own port and for a second account. In a saved file the button gives the command. The ask is there as soon as the garden has seen a visitor sent to sign in, even when nothing in the code said the app has accounts, and it goes once the sign-in is saved.

## Your browser's own sign-in

Often there is nothing to press. After `vibegarden init` the garden lives at your app's own address, so when you are signed in to your app in your browser, the garden takes a copy of that sign-in by itself: from the garden's page, or on a Vite app from the bubble on your app's pages, without the garden being open. It checks that the copy opens a page a visitor is kept out of, and pictures the signed-in pages with it. That user's person round the tree comes out from under the padlock, and nothing else is said.

The copy is kept as privately as any other sign-in, and is never renewed by the garden: your browser stays the one that renews your session, and the garden follows it. It goes to the first signed-in user. The garden can't tell which account your browser is signed in as, so another account (Admin) asks first: in its view, **Use this browser’s sign-in** stands beside **Sign in as someone else**, and the copy is kept for that account only when it opens that account's own pages. A garden on its own port (a bare `vibegarden`) sees your app's cookies, and its storage only when you use your app through the garden's address. Never in a builder's preview. `VIBEGARDEN_BORROW=0` turns it off.

## A demo login

When there is no sign-in to hand, the garden uses a demo login. A demo login is a made-up account that exists only for the garden's own browser: your app's real pages draw as if someone were signed in, and no account is created in your app or its backend. The garden builds it from your app's own code, the same way every time, and tries it on your pages first. When your browser's own sign-in doesn't get in, the garden uses a demo login that opened a page with no click, and asks you to **Sign in** only when neither works. Every page it opens says it was opened with one. **Stop using it** turns it off and keeps it off: **Use a demo login** then stands beside **Sign in**. A real sign-in takes its place as soon as you make one. Where your code tells kinds of people apart (a recruiter, a candidate, a client; a seller, a buyer), each is a journey with a demo login of its own, and sees what that person would.

It knows Supabase, Firebase, Clerk, Auth0, Base44, Convex, Appwrite, PocketBase, Better Auth and Auth.js in the browser, and an app's own API with a cookie or a token. Pages your app's own server checks or draws (Next.js, SvelteKit) open too, after `vibegarden init`: your dev server answers the garden's browser, and only that, as the made-up person, for Auth.js, Better Auth, Supabase, Clerk and a sign-in of your app's own (`getCurrentUser`, `useSession` and the like). Your own tabs, the live frame and a build never are.

**Such a page reads the data your app is running on**, so an admin's page can list the rows of the database your dev server uses. The garden then says "over the data your app is running on" in place of "with none of your data", and the pictures stay on your computer. What such a page saves in Postgres (`pg`, `postgres`, Drizzle, Prisma) is rolled back and a save to Supabase is never sent. With another database (MongoDB, MySQL) it is done only when that database is on your computer, and what a page saves as it opens is kept there, as when you open it yourself. Another service the page calls as it is made (an email, say) is called.

In an app builder's preview, a demo login is used on a Vite app whose server draws no pages and on TanStack Start, your app's server is told nothing of it, and anyone with the preview link can see the pictures it takes.

Where your dev server can't answer, the button is **Make a demo login**: it runs a private copy of your app for a minute or so, with made-up settings and without your `.env` files, then deletes it. Where only some pages need that, the garden shows the others at once and offers **Open those pages too**. A page that needs a real record of that person's still needs **Sign in**. `VIBEGARDEN_SKETCH=0` turns demo logins off.

**On Supabase, a list that would be empty has a few sample rows**, such as "Sample order 1", so a page of cards or a table shows how it looks, and a card leads to its own page. They are made up from your code and saved nowhere, and the garden then says "with sample data and none of yours". A page that breaks on one is shown with its lists empty. Tables of roles, permissions, invitations and bans get none.

Pages before and after a change are opened the same way: a signed-in user's with a demo login made from that version's code, showing none of your data. One that still stops at a sign-in opens with the sign-in the garden has saved, or offers **Sign in** ([Changes](changes.md)).

## Your app's own dev sign-in

Where your app has a sign-in for development only (an address that signs in a test user, or a cookie it takes in development), set it for each user in `.vibegarden/tests.json`, and the garden pictures their pages with no one signing in. See [settings](settings.md#your-app-can-sign-in-by-itself).

## Who is who

`guest` is Visitor · Signed out; `member` is Member · Signed in; another account keeps its name (`admin` is Admin · Signed in). An area of the app named for an account (`/admin`, `/staff`, `/moderator`) makes that account a journey before anyone signs in; its pages are on its tree alone, never opened as someone who isn't one. A role config, passed with `--config`, can name them differently (`{ "roles": [{ "name": "newcomer", "user": "New account" }] }`) and add a journey that starts on a record (owner, collaborator); those pages are listed, but not pictured yet.

## Where a sign-in is kept

A saved sign-in holds credentials. `signin` keeps it in `~/.vibegarden/.sessions/<repo>/<who>.json`, readable only by you and outside the output folder; the generated files never include it. Delete the file to stop picturing that user's pages. The Chrome window `signin` opens keeps a profile of its own for the app, as privately, in `~/.vibegarden/.sessions/.chrome/<repo>/`, so a sign-in provider (Google, GitHub) is remembered there; the app's own cookies and storage are cleared each time it opens, so what it saves is always the sign-in you make then.

`signin` treats a session endpoint answering with a user id as signed in, or, for an app that keeps its session in the browser (Supabase, as Lovable apps do), the window coming back to the app from its sign-in form holding a new session. It uses `/api/auth/get-session` unless you pass `--session-path`, and the address the live garden finds unless you pass `--url`.

Each try a live garden makes at getting in as your app's users is written to `signin/log.jsonl` in the output folder, with why it didn't work: names and paths only, never a cookie's or token's value. Send it when a sign-in doesn't work.
