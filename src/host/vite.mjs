// The Vite plugin: /vibegarden in the app's own dev server.
//
//   import vibegarden from "vibegarden/vite";
//   export default defineConfig({ plugins: [react(), vibegarden()] });
//
// In an app builder's preview (Lovable, Bolt, Replit), served from the
// builder's domain, use vibegarden({ preview: true }): read-only, any host.
//
// apply: "serve", so a build never runs it. The dev server's watcher passes
// file events to the garden; its own address gets one more line. The app's
// pages get the bubble (src/viewer/bubble.js), a way into the garden from
// every page: through transformIndexHtml for an app with its own
// index.html, and on the HTML the server renders itself for one without
// (SvelteKit, React Router's framework mode: injectBubble);
// vibegarden({ bubble: false }) leaves it out. openSignin is how
// a sign-in window opens (src/signin.mjs): a test passes its own, headless
import { appLocation, BASE, createHost } from "./core.mjs";
import { outFor, previewOut } from "../suite-paths.mjs";
import { relative } from "node:path";
import { injectBubble } from "./inject.mjs";
import { runAs, standInServer } from "../stand-in-server.mjs";
import { withStandIn } from "../stand-in-transform.mjs";

// Vite's own client, on every page its dev server serves, loads the bubble
// too where the page didn't already: a page the server renders itself and
// another server streams (TanStack Start in Lovable's sandbox) can reach the
// browser without the line injectBubble adds
const VITE_CLIENT = /[\\/]vite[\\/]dist[\\/]client[\\/]client\.mjs$/;
// So does a TanStack app's root route, on every page of its own: Lovable runs
// these apps on a server of its own (oj), which writes their HTML itself and
// has its own client in place of Vite's, but runs this plugin's transform on
// the app's modules. The same module runs on the server, where it does nothing
const ROOT_ROUTE = /\bcreateRootRoute(?:WithContext)?\b/;
// An address of the garden's own
const OWN = new RegExp(`^${BASE}(?:[/?]|$)`);
const BUBBLE_LOADER = `
;(() => {
  if (typeof document === "undefined" || window.__vibegardenFrame) return;
  const add = () => {
    if (document.querySelector('script[src$="${BASE}/bubble.js"]')) return;
    const script = document.createElement("script");
    script.src = "${BASE}/bubble.js";
    script.defer = true;
    document.head.append(script);
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", add, { once: true }); else add();
})();
`;

export default function vibegarden({ out = null, preview = false, bubble = true, openSignin = undefined } = {}) {
  let host = null, standIn = null, root = null;
  return {
    name: "vibegarden",
    // Its middlewares before any other plugin's: a framework that serves
    // every address itself (TanStack Start) would answer /vibegarden, and
    // draw its pages without the garden's requests told apart, wherever
    // init put the plugin in the list
    enforce: "pre",
    apply: (_config, { command }) => command === "serve" && process.env.VIBEGARDEN_HISTORICAL !== "1",
    async configureServer(server) {
      const { repo, app } = await appLocation(server.config.root);
      // The garden's own requests, for someone made up where they say so.
      // Never in a builder's preview, which others can reach
      if (!preview) {
        root = server.config.root;
        standIn = standInServer("vite");
        const { loadEnv } = await import("vite").catch(() => ({}));
        standIn.env = () => ({ ...process.env, ...(loadEnv && server.config.envDir !== false ? loadEnv(server.config.mode, server.config.envDir ?? root, "") : {}) });
        server.middlewares.use((req, res, next) => runAs(standIn, req, next));
      }
      host = createHost({ repo, app, out: out ?? await (preview ? previewOut : outFor)(server.config.root), preview: preview === true, openSignin });
      server.middlewares.use((req, res, next) => {
        if (host.handleNode(req, res)) return;
        if (bubble !== false) injectBubble(req, res);
        next();
      });
      // What a framework puts ahead of the plugins once they are all in (Astro's
      // trailingSlash: "always" answers 404 for any address without one) passes
      // over the garden's own. What stood there before, as Vite's check of the
      // host does, still sees them
      const ahead = new Set(server.middlewares.stack);
      server.httpServer?.once("listening", () => {
        for (const layer of server.middlewares.stack) {
          if (ahead.has(layer)) break;
          const { handle } = layer;
          layer.handle = (req, res, next) => (OWN.test(req.url) ? next() : handle(req, res, next));
        }
      });
      server.watcher.on("all", (event, file) => host.changed(file));
      server.httpServer?.once("close", () => host.close());
      // Listening: the garden can take its pictures of the app's pages
      // at the address it bound (127.0.0.1, [::1], or localhost for any)
      server.httpServer?.once("listening", () => {
        const { port, address } = server.httpServer.address() ?? {};
        const name = !address || address === "::" || address === "0.0.0.0" ? "localhost" : address.includes(":") ? `[${address}]` : address;
        const origin = port ? `${server.config.server?.https ? "https" : "http"}://${name}:${port}` : null;
        if (origin) { host.garden.appAt(origin); host.setApp(origin); }
      });
      // A server another one holds (middleware mode, a builder's wrapper):
      // the port its config names, on this machine
      if (!server.httpServer && server.config.server?.port) {
        const origin = `http://localhost:${server.config.server.port}`;
        host.garden.appAt(origin); host.setApp(origin);
      }
      const printUrls = server.printUrls?.bind(server);
      if (printUrls) {
        server.printUrls = () => {
          printUrls();
          const local = server.resolvedUrls?.local?.[0];
          if (local) server.config.logger.info(`  ➜  Vibegarden: ${new URL(BASE + "/", local).href}`);
        };
      }
    },
    // The line that answers for the app's sign-in library, on its own code
    transform: {
      order: "pre",
      handler(code, id) {
        const file = id.split("?")[0];
        if (bubble !== false && VITE_CLIENT.test(file)) return { code: code + BUBBLE_LOADER, map: null };
        if (id.includes("node_modules") || id.includes("\0") || !/\.[cm]?[jt]sx?$/.test(file)) return null;
        // At the module's end, so every line stays where it was
        const loads = bubble !== false && ROOT_ROUTE.test(code) ? code + BUBBLE_LOADER : null;
        const made = standIn ? withStandIn(loads ?? code, { key: relative(root, file).replace(/\\/g, "/") }) : null;
        return made ?? loads ? { code: made ?? loads, map: null } : null;
      },
    },
    transformIndexHtml() {
      return bubble === false ? [] : [{ tag: "script", attrs: { src: `${BASE}/bubble.js`, defer: true }, injectTo: "body" }];
    },
  };
}
