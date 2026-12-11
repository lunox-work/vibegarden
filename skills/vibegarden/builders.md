# Vibegarden in an app builder

For Lovable, Bolt, Replit, Emergent and other builders where the app runs in a hosted preview. The preview is served from the builder's own domain, so Vibegarden runs there in **preview mode**: anyone with the preview link can read the garden, nothing can act on it, and it never reaches a published build.

Vibegarden itself calls no model. Setting it up is one small edit. Writing tests is the only step that spends the builder's credits each time, so it is offered, not done unasked.

## 1. Ask first

Tell the user what will change, then wait for a yes:

- one devDependency, `vibegarden`;
- one line in the dev config (Vite), or one route file and one config entry (Next.js);
- anyone with the preview link can see the garden: page names, test titles and results. The app's source is already visible to them through the dev preview.

## 2. Set it up

**With a shell** (Replit, Emergent):

```sh
npx vibegarden init --preview --yes
```

It installs vibegarden with the project's package manager, then edits the config. Follow what init prints. It changes nothing when it can't edit the config safely and prints the lines to add instead.

**Without a shell** (Lovable, Bolt), make the edits yourself.

1. In `package.json`, add `"vibegarden": "^0.5.0"` to `devDependencies`. The builder installs it.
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

4. Other frameworks, or a Next.js app with only a `pages/` folder, have no preview garden. Skip to tests, or stop here and say so.

Restart the dev server if the builder doesn't, then open `<preview address>/vibegarden`. If it shows an error, or the app's preview stops working, undo the edits (below) and tell the user what you saw. Never leave a dev config that stops the app.

## 3. Tests (ask first)

The garden starts from the app's routes and its existing tests. To add Vibegarden's own tests, ask the user first and say it uses credits once; after that the file runs without an agent.

Then follow [tests.md](tests.md), as on a computer:

- write `.vibegarden/tests.generated.json` in the app's folder. Edit it in place on later passes and keep every id;
- read each page's code for its type, its validation rules, limits, error branches and API calls, and cite them in `evidence`;
- there is no `crawl.json` here, so take targets (labels, roles, placeholder text) and real paths from the code and seed data;
- mark every test that saves data `writes: true`;
- read the app's backend address from its environment file (for a Lovable app, `VITE_SUPABASE_URL` in `.env`) and put its host in `settings.writeHosts`, for example `"writeHosts": ["abc.supabase.co"]`. Tests then can't save there: a test not marked as saving is broken if it tries, and one marked `writes: true` stays pending ("tests only save on this computer");
- list in `settings.reads` only the POST requests you have checked in the code are reads, such as a session refresh (`"POST /auth/v1/token"`) or a read-only RPC;
- never write to `.vibegarden/tests.json`, which belongs to the user.

The new tests appear in the garden as **pending**: written, not yet run.

## 4. Running tests

Tests need a browser and the app running on the same machine.

- **With a shell** (Replit, Emergent): with the dev server running inside the project, run `npx vibegarden test --no-open` in the app's folder. It finds the dev server by itself (`--url http://localhost:<dev port>` names it otherwise); never point it at the published site or a production database. The first run installs Playwright and Chromium by itself. If Chromium then won't start for missing system libraries, run `npx playwright install --with-deps chromium` once and try again. Add `--reset "<the app's reset command>"`, or `--allow-writes` when it has none, only when the user agreed that tests may change data in that dev app. If the browser still won't start, leave the tests pending and say so.
- **Without a shell** (Lovable, Bolt): the tests run on a computer once the project is synced there (for example through the builder's GitHub sync): `npm install`, start the dev server, then `npx vibegarden test` in the app's folder.

## 5. A change before and after (ask first)

To show one feature before and after a change, the test has to run on a computer, as in step 4. With the project synced there:

1. On the computer, with the dev server running, before the builder edits: `npx vibegarden before <test id> --name "<feature>"` in the app's folder. If the builder already made the edit, record the before side from the commit before it: add `--at <commit> --start "npx vite --port {port} --strictPort"` (the project's own dev command, with `{port}`), and go to step 2's `after`.
2. Make the change in the builder. Pull it onto the computer, check the dev server shows it, then `npx vibegarden after`. On that computer its `See it:` address opens the change in a live garden.
3. In the builder's preview, open `/vibegarden`, choose **Open a change** in the footer and pick the one file on the `File:` line the command printed, or drop it on the garden. The file stays in the browser; nothing is uploaded to the builder. If the builder's editor frame won't open a file picker, open the preview in its own tab and try there.
4. For pages at desktop, tablet and phone sizes: every `npx vibegarden test` on the computer names a file on its `Pages:` line to open the same way.

Never claim the after side works unless `after` printed **After: Works**.

The same pages file brings each picture's parts. In the preview, **Edit page** over a page's picture lets the user click parts and write what should change on each; **Copy request** gives one request to paste into the builder's chat. When such a request reaches you ("Each note points at one part of a page…"), check each named file and line before editing: the pictures come from the last run on the computer, and the code may have moved since.

## 6. Report

- Where to open the garden: `<preview address>/vibegarden`, and that anyone with that link can see it.
- The files you changed or wrote.
- How many tests you wrote, on which pages, and that they are pending until run. Don't guess page or test totals: the garden counts them.
- After a run, report as [SKILL.md](SKILL.md) describes, in the same words: **works**, **broken**, **pending**. Never say a test works unless a run shows it.

## Undo

Remove `vibegarden` from `devDependencies`, the `vibegarden/vite` import and the `vibegarden({ preview: true })` entry, or the `app/vibegarden/` route folder and the `serverExternalPackages` entry. `.vibegarden/` holds only tests; keep it unless the user asks.
