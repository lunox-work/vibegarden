# Vibegarden in an app builder

For Lovable, Bolt, Replit, Emergent and other builders where the app runs in a hosted preview. The preview is served from the builder's own domain, so Vibegarden runs there in **preview mode**: anyone with the preview link can read the garden, nothing can act on it, and it never reaches a published build.

Vibegarden itself calls no model. Setting it up is one small edit.

## 1. Ask first

Tell the user what will change, then wait for a yes:

- one devDependency, `vibegarden`;
- one line in the dev config (Vite), or one route file and one config entry (Next.js);
- a short note in the file you read your instructions from (`AGENTS.md`; also `replit.md` on Replit, `.bolt/prompt` on Bolt), asking you to write down each change you make to the app in a small file under `.vibegarden/changes/`, which the garden shows under **Changes**. Leave it out if the user doesn't want it;
- anyone with the preview link can see the garden: page names, their addresses, when each last changed, and pictures of its pages: those a visitor can open and, on a Vite app whose server draws no pages, those behind the sign-in, opened with a made-up account and none of the users' data. The app's source is already visible to them through the dev preview.

## 2. Set it up

**With a shell** (Replit, Emergent):

```sh
npx -y vibegarden@latest init --preview
```

It installs vibegarden with the project's package manager, then edits the config. Follow what init prints. It changes nothing when it can't edit the config safely and prints the lines to add instead.

**Without a shell** (Lovable, Bolt), make the edits yourself.

1. In `package.json`, add `"vibegarden": "^0.6.23"` to `devDependencies`. The builder installs it.
2. **Vite** (`vite.config.ts`, `.js` or `.mjs`): add the import and the plugin, keeping everything else as it is.

   ```ts
   import vibegarden from "vibegarden/vite";

   export default defineConfig({
     plugins: [react(), vibegarden({ preview: true })],
   });
   ```

3. **Next.js App Router** instead: create `app/vibegarden/[[...path]]/route.ts` (in `src/app/` when the app lives there). Not where `next.config` has `output: "export"`: a static site's build fails with this route in it, so stop here and say so.

   ```ts
   export const dynamic = "force-dynamic";

   export async function GET(request: Request) {
     if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });
     const handler = await import("vibegarden/next/preview");
     return handler.GET(request);
   }

   export const HEAD = GET;
   ```

   Then add `"vibegarden"` to `serverExternalPackages` in `next.config` (create the list if it's missing).

4. Other frameworks, or a Next.js app with only a `pages/` folder, have no preview garden. Stop here and say so.

5. Add this to `AGENTS.md` as it is, marks and all, below what is there (create the file if it's missing); on Bolt, to `.bolt/prompt` too. In a project whose app is in a subfolder, put that folder before each `.vibegarden/` in it. Then write `.vibegarden/.gitignore` with the one line `asked/`, so that what the person asks for stays out of the repository.

````md
<!-- vibegarden:changes:start -->

## Write down what you change (Vibegarden)

When a request will change what this app does or shows, write two small files with the same name, `<date>-<a few words>.json`. The person reads them in Vibegarden, beside the pages before and after. Write none for a refactor, tests, docs or formatting.

**1. Before you start: what you were asked for,** in `.vibegarden/asked/`. Git ignores that folder, so it stays on this computer: never commit it. If `.vibegarden/.gitignore` doesn't say `asked/`, add that line first.

```json
{
  "asked": [
    { "id": 1, "kind": "logic", "page": "/checkout", "thing": "Free delivery", "after": "from $50" },
    { "id": 2, "kind": "logic", "page": "/checkout", "thing": "Free delivery", "who": "members", "stays": true },
    { "id": 3, "kind": "visual", "page": "/checkout", "thing": "“Pay now” button", "how": "larger" },
    { "id": 4, "kind": "visual", "page": "/checkout", "thing": "Bar for free delivery", "how": "new, shows how much is left" }
  ]
}
```

- One line for each thing asked for. Keep what the person gave: where it is to change, names, addresses, numbers. Add nothing they didn't say: for "make it bigger" that is "larger", not a size or a place you chose. What you decide yourself goes in the second file alone.
- `thing`: what it is about, by its name. For a part of a page, the words on it in “quotes”, and what it is. `who`: only where it was asked for some people.
- Then one of these: `after`, the value asked for; `how`, what should be different, in a few words ("larger", "open in a new tab", "removed"); or `"stays": true`, for what was to stay as it is. "new" alone only says that it wasn't there.

**2. When it is done, before you commit: what you changed,** in `.vibegarden/changes/`. Commit this one with the change.

First read your whole change again (`git diff`, or the files you changed), as someone who didn't write it, and look for what it does beyond what was asked:

- Where else is the code you changed used, and what is different there now?
- What happens now to the other cases that go through it: nothing filled in, a failure, something saved earlier, another kind of user, the same thing done twice?
- What did the old code do, check or show that the new code doesn't?

Mend what is a mistake. What stays and people could notice gets its own line below, as much as what was asked for. Write only what you can point to in the code, and nothing where there is nothing.

```json
{
  "version": 1,
  "lines": [
    {
      "for": 1,
      "kind": "logic",
      "page": "/checkout",
      "says": "Free delivery starts at $50, was $75",
      "file": "src/cart/delivery.ts",
      "code": "subtotal >= 50"
    },
    {
      "for": 4,
      "kind": "visual",
      "page": "/checkout",
      "says": "A bar shows how far the cart is from free delivery",
      "file": "src/cart/DeliveryBar.tsx",
      "code": "<DeliveryBar left={50 - subtotal} />"
    }
  ]
}
```

- One line for each thing that changed. `logic`: what the app does (rules, limits, checks, who may do what, what is saved or fetched, errors). `visual`: what a page shows.
- `for`: the `id` of the thing asked for that the line does. Leave it out for what nobody asked for.
- `says`: what is different for the people who use the app, in one plain sentence, with the old value where there was one. Say what the code does now, not what was asked for.
- `file` and `code`: the file, and a short piece copied exactly from a line you changed. For something you removed, copy the code that went. A line whose code isn't in the change is left out.
- `page`: the page's route. Leave it out where no page shows it.
- `replay`: optional, beside `lines`, and only where it takes a click to see the change (a dialog, an error, a second step). The steps to it, like `"replay": [{ "goto": "/checkout" }, { "click": { "role": "button", "name": "Details" } }]`. Also `fill` and `select`, each with a `value`, and `press`, a key. Name a thing by its `role` and `name`, or by `label`, `text` or `placeholder`. Vibegarden plays them in throwaway copies of the app. End before a step that saves, pays, sends or deletes.

Don't edit older files in either folder. Never put a key, a password or personal data in one.

<!-- vibegarden:changes:end -->
````

Restart the dev server if the builder doesn't, then open `<preview address>/vibegarden`. If it shows an error, or the app's preview stops working, undo the edits (below) and tell the user what you saw. Never leave a dev config that stops the app.

## 3. What the preview shows

The tree of the app's pages, from its routes, and when each page's code last changed where the builder keeps a git history. The garden runs in the builder's sandbox beside the dev server, and takes its own pictures of every page a visitor can open there, with the sandbox's Chromium (Lovable has one) or one it installs into the sandbox once. Under **Changes**, on Vite, a click on a change opens every page it changed before and after: the garden starts the older version in the sandbox and pictures it. The first pictures take a minute or two; the tree comes into leaf as they arrive.

Pages behind a sign-in: a preview garden never signs in as anyone. On a Vite app whose pages are drawn in the browser (React Router, Lovable's older stack) and on TanStack Start (Lovable's newer one), it opens them with a demo login, a made-up account that exists only in the garden's own browser: no account is created, the app's server is told nothing of it, and none of the users' data is shown. On Next.js and any other app whose server decides who sees a page, and for a page a demo login can't open, they stay drawn as pending. To see those, the project has to run on a computer (for example through the builder's GitHub sync): `npm install`, start the dev server, then `npx vibegarden` in the app's folder. Never point anything at the published site or a production database.

**Edit page** over a page's picture lets the user click parts and write what should change on each; **Copy prompt** gives one request to paste into the builder's chat. When such a request reaches you ("Each note points at one part of a page…"), check each named file and line before editing: the code may have moved since the picture was taken.

## 4. Report

- Where to open the garden: the bubble at the bottom right of any page of the builder's own preview, then **Open the garden**; or the path `/vibegarden` in the preview (Lovable: type `/vibegarden` into the preview's address bar). Don't give a shareable or published address: those serve a build, where the garden never is, and show the app's not-found page.
- Lovable only: if the bubble is missing, or `/vibegarden` shows the app's not-found page, click the refresh button beside the preview's address bar and wait 10 to 20 seconds. Lovable shows a saved build of the app while its sandbox sleeps, and the garden is only in the running app. Tell the user this with the path: they will meet it when they come back later. It is no fault in the setup, so change no code for it.
- That anyone with the preview link can see it.
- The files you changed.
- Don't guess page totals or picture counts: the garden counts them.

## Undo

Remove `vibegarden` from `devDependencies`, the `vibegarden/vite` import and the `vibegarden({ preview: true })` entry, or the `app/vibegarden/` route folder and the `serverExternalPackages` entry, and what stands between `<!-- vibegarden:changes:start -->` and `<!-- vibegarden:changes:end -->` in `AGENTS.md`, `replit.md` and `.bolt/prompt`, marks and all. Leave the app's `.vibegarden/` folder, if it has one, unless the user asks.
