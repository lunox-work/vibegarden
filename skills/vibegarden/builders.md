# Vibegarden in an app builder

For Lovable, Bolt, Replit, Emergent and other builders where the app runs in a hosted preview. The preview is served from the builder's own domain, so Vibegarden runs there in **preview mode**: anyone with the preview link can read the garden, nothing can act on it, and it never reaches a published build.

Vibegarden itself calls no model. Setting it up is one small edit.

## 1. Ask first

Tell the user what will change, then wait for a yes:

- one devDependency, `vibegarden`;
- one line in the dev config (Vite), or one route file and one config entry (Next.js);
- anyone with the preview link can see the garden: page names, their addresses and when each last changed. The app's source is already visible to them through the dev preview.

## 2. Set it up

**With a shell** (Replit, Emergent):

```sh
npx -y vibegarden@latest init --preview --yes
```

It installs vibegarden with the project's package manager, then edits the config. Follow what init prints. It changes nothing when it can't edit the config safely and prints the lines to add instead.

**Without a shell** (Lovable, Bolt), make the edits yourself.

1. In `package.json`, add `"vibegarden": "^0.6.0"` to `devDependencies`. The builder installs it.
2. **Vite** (`vite.config.ts`, `.js` or `.mjs`): add the import and the plugin, keeping everything else as it is.

   ```ts
   import vibegarden from "vibegarden/vite";

   export default defineConfig({
     plugins: [react(), vibegarden({ preview: true })],
   });
   ```

3. **Next.js App Router** instead: create `app/vibegarden/[[...path]]/route.ts` (in `src/app/` when the app lives there):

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

The tree of the app's pages, from its routes, and when each page's code last changed where the builder keeps a git history. It has no pictures: those are taken by a browser on the same machine as the app, and a preview garden never opens one.

To see pictures, the project has to run on a computer (for example through the builder's GitHub sync): `npm install`, start the dev server, then `npx vibegarden` in the app's folder. Never point anything at the published site or a production database.

In a garden with pictures, **Edit page** over a page's picture lets the user click parts and write what should change on each; **Copy request** gives one request to paste into the builder's chat. When such a request reaches you ("Each note points at one part of a page…"), check each named file and line before editing: the pictures were taken on the computer, and the code may have moved since.

## 4. Report

- Where to open the garden: `<preview address>/vibegarden`, and that anyone with that link can see it.
- The files you changed.
- Don't guess page totals: the garden counts them.

## Undo

Remove `vibegarden` from `devDependencies`, the `vibegarden/vite` import and the `vibegarden({ preview: true })` entry, or the `app/vibegarden/` route folder and the `serverExternalPackages` entry. Leave the app's `.vibegarden/` folder, if it has one, unless the user asks.
