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
import { outFor } from "../suite-paths.mjs";
import { injectBubble } from "./inject.mjs";

export default function vibegarden({ out = null, preview = false, bubble = true, openSignin = undefined } = {}) {
  let host = null;
  return {
    name: "vibegarden",
    apply: (_config, { command }) => command === "serve" && process.env.VIBEGARDEN_HISTORICAL !== "1",
    async configureServer(server) {
      const { repo, app } = await appLocation(server.config.root);
      host = createHost({ repo, app, out: out ?? await outFor(server.config.root), preview: preview === true, openSignin });
      server.middlewares.use((req, res, next) => {
        if (host.handleNode(req, res)) return;
        if (bubble !== false) injectBubble(req, res);
        next();
      });
      server.watcher.on("all", (event, file) => host.changed(file));
      server.httpServer?.once("close", () => host.close());
      // Listening: the garden can take its pictures of the app's pages
      // at the address it bound (127.0.0.1, [::1], or localhost for any)
      server.httpServer?.once("listening", () => {
        const { port, address } = server.httpServer.address() ?? {};
        const name = !address || address === "::" || address === "0.0.0.0" ? "localhost" : address.includes(":") ? `[${address}]` : address;
        if (port) host.garden.appAt(`${server.config.server?.https ? "https" : "http"}://${name}:${port}`);
      });
      const printUrls = server.printUrls?.bind(server);
      if (printUrls) {
        server.printUrls = () => {
          printUrls();
          const local = server.resolvedUrls?.local?.[0];
          if (local) server.config.logger.info(`  ➜  Vibegarden: ${new URL(BASE + "/", local).href}`);
        };
      }
    },
    transformIndexHtml() {
      return bubble === false ? [] : [{ tag: "script", attrs: { src: `${BASE}/bubble.js`, defer: true }, injectTo: "body" }];
    },
  };
}
