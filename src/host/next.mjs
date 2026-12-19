// The Next.js route: /vibegarden in the app's own dev server. One file,
// app/vibegarden/[[...path]]/route.ts:
//
//   export { GET, HEAD, POST } from "vibegarden/next";
//   export const dynamic = "force-dynamic";
//
// It answers 404 unless NODE_ENV is "development", so a production build
// serves nothing here. Next reloads route modules as files change, so the
// host lives on globalThis and is made once per dev server. It watches the
// app's folder itself.
//
// Bind this Next.js dev server to loopback. The route checks Host and the
// address supplied by Next, since it has no access to the socket. In an app
// builder's preview, export from vibegarden/next/preview instead.
import { appLocation, createHost } from "./core.mjs";
import { outFor, previewOut } from "../suite-paths.mjs";

export const dynamic = "force-dynamic";

// The route handlers for one mode; next/preview uses { preview: true }
export function nextHandlers({ preview = false } = {}) {
  const key = Symbol.for(preview ? "vibegarden.next.preview-host" : "vibegarden.next.host");
  function hostFor(dir) {
    // One that couldn't be made isn't kept: the next request tries again
    globalThis[key] ??= (async () => {
      const { repo, app } = await appLocation(dir);
      const host = createHost({ repo, app, out: await (preview ? previewOut : outFor)(dir), preview });
      host.watchFolder(dir);
      return host;
    })().catch((error) => { delete globalThis[key]; throw error; });
    return globalThis[key];
  }
  async function GET(request, { cwd = process.cwd(), env = process.env.NODE_ENV } = {}) {
    if (env !== "development") return new Response("Not found.", { status: 404 });
    const host = await hostFor(cwd);
    const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1).trim();
    return host.handleWeb(request, { address: forwarded });
  }
  return { GET, HEAD: GET };
}

export const { GET, HEAD } = nextHandlers();
export const POST = GET;
