# In an app builder

Lovable, Bolt and Replit serve the app's preview from their own domains, and the live garden normally answers only on `localhost`. Preview mode lets the builder's preview show it:

```ts
// vite.config.ts
import vibegarden from "vibegarden/vite";
export default defineConfig({ plugins: [react(), vibegarden({ preview: true })] });
```

For Next.js App Router, the route file `app/vibegarden/[[...path]]/route.ts` loads `vibegarden/next/preview` instead of `vibegarden/next`. With a shell, `npx vibegarden init --preview` makes either edit. Without one, the [skill](../../README.md#let-your-agent-do-it)'s agent makes it ([builders.md](../../skills/vibegarden/builders.md)).

Preview mode reads only. It answers `GET` from any host, and on Vite the one `POST` it takes opens a before and after, which only reads older versions; it never accepts agent requests, never signs in as anyone, and a **Shared preview** tag says, when you point at it, "Anyone with this preview link can see this garden." It still never runs in a build. The garden runs in the builder's sandbox beside the dev server and takes its pictures there, of every page a visitor can open, with the sandbox's own Chromium (Lovable's has one) or one it installs into the sandbox once, never on your computer. On Vite, **Changes** opens a page before and after the same way, starting the older version in the sandbox; the Next.js preview opens none. Where the sandbox's home folder has under 1 GB free, the garden keeps its files in the system's temporary folder instead. Pages behind a sign-in are pictured with a [demo login](sign-in.md#a-demo-login), a made-up account with none of your data, on a Vite app whose pages are drawn in the browser (React Router, Lovable's older stack) and on TanStack Start (Lovable's newer one). Your app's server is told nothing of it, so a page the server itself keeps for signed-in users stays pending, as every such page does on Next.js: to picture those, sync the project to a computer and run it there.
