# Vibegarden in an app builder

For Lovable, Bolt, Replit, Emergent and other builders where the app runs in a hosted preview. The preview is served from the builder's own domain, so Vibegarden runs there in **preview mode**: anyone with the preview link can read the garden, nothing can act on it, and it never reaches a published build.

Vibegarden itself calls no model. Setting it up is one small edit.

## 1. Ask first

Tell the user what will change, then wait for a yes:

- one devDependency, `vibegarden`;
- one line in the dev config (Vite), or one route file and one config entry (Next.js);
- anyone with the preview link can see the garden: page names, their addresses, when each last changed, and pictures of its pages: those a visitor can open and, on a Vite app whose server draws no pages, those behind the sign-in, opened with a made-up account and none of the users' data. The app's source is already visible to them through the dev preview.

## 2. Set it up

**With a shell** (Replit, Emergent):

```sh
npx -y vibegarden@latest init --preview
```

It installs vibegarden with the project's package manager, then edits the config. Follow what init prints. It changes nothing when it can't edit the config safely and prints the lines to add instead.

**Without a shell** (Lovable, Bolt), make the edits yourself.

1. In `package.json`, add `"vibegarden": "^0.6.15"` to `devDependencies`. The builder installs it.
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

Remove `vibegarden` from `devDependencies`, the `vibegarden/vite` import and the `vibegarden({ preview: true })` entry, or the `app/vibegarden/` route folder and the `serverExternalPackages` entry. Leave the app's `.vibegarden/` folder, if it has one, unless the user asks.
