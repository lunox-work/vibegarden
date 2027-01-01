// The Next.js host: /vibegarden in the app's own dev server. Where next.config
// goes through withVibegarden it answers ahead of Next's router (answerNode,
// through ahead.mjs) and the app needs nothing else. Where it can't, and in an
// app set up before that was enough, one file does,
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
//
// With both, answerNode answers first, with the socket's own address.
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
  // Node's request and response, from the dev server's own server, before
  // Next routes it (ahead.mjs): the same host as the route's
  async function answerNode(req, res, { cwd = process.cwd() } = {}) {
    const host = await hostFor(cwd);
    if (!host.handleNode(req, res)) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }); res.end("Not found."); }
  }
  return { GET, HEAD: GET, answerNode };
}

export const { GET, HEAD, answerNode } = nextHandlers();
export const POST = GET;
