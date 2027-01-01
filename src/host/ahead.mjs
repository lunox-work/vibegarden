// /vibegarden answered ahead of a Next.js app's own router, in next dev.
//
// withVibegarden (next-config.cjs) runs in the dev server's process when
// Next loads next.config. There, every request a Node HTTP server of the
// process hears passes here first: one for /vibegarden or under it is handed
// to the garden's own handler (next.mjs answerNode, the route's host), and
// Next never sees it. So the app's middleware (a sign-in page it sends
// everyone to, a language it puts in the address), and a page or a setting
// behind it that fails, can't keep the garden from answering. The app's
// middleware isn't edited, and init writes a route only where next.config
// can't go through withVibegarden. Where the config asks for the bubble, the
// app's own pages get its line on their way out (passBubble in inject.mjs).
//
// Only in development (NODE_ENV, as the route), and only what the route
// answers: the host refuses a request that isn't from this machine. A
// websocket (Next's HMR) is an "upgrade", never a "request", and is left
// alone, as is every other event. A server of the garden's own in the same
// process (the frame proxy, which passes the app's pages through, bubble
// and all) is marked with OWN_SERVER and skipped.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, F1
import http from "node:http";
import https from "node:https";

const AHEAD = Symbol.for("vibegarden.next.ahead");
export const OWN_SERVER = Symbol.for("vibegarden.own-server");

// The garden's own addresses: /vibegarden, and anything under it
export const gardenPath = (url) => /^\/vibegarden(?:[/?#]|$)/.test(String(url ?? ""));

// A server the garden made for itself, never answered ahead
export const ownServer = (server) => { server[OWN_SERVER] = true; return server; };

// answer(req, res): the garden's handler, which answers the request in
// full. Installed once a process: a second call (Next loads its config more
// than once) changes nothing and gives false. env: whose NODE_ENV decides,
// read at each request. page(req, res): hears every other request first,
// before Next does
export function answerAhead(answer, { servers = [http.Server, https.Server], env = process.env, page = null } = {}) {
  // Kept on globalThis, not on emit: another wrapper (the stand-in's,
  // src/stand-in-server.mjs) goes round this one after it
  const done = (globalThis[AHEAD] ??= new WeakSet());
  let made = false;
  for (const Server of servers) {
    if (done.has(Server.prototype)) continue;
    const emit = Server.prototype.emit;
    Server.prototype.emit = function (event, req, res, ...rest) {
      if (event === "request" && !this[OWN_SERVER] && env.NODE_ENV === "development" && gardenPath(req?.url)) {
        Promise.resolve().then(() => answer(req, res)).catch(() => {
          if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
          res.end("Vibegarden couldn't read the app.");
        });
        return true;
      }
      if (page && event === "request" && !this[OWN_SERVER] && env.NODE_ENV === "development") page(req, res);
      return emit.call(this, event, req, res, ...rest);
    };
    done.add(Server.prototype);
    made = true;
  }
  return made;
}
