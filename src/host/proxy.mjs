// The live garden a bare `vibegarden` keeps open at a terminal: for an app
// with no plugin, a proxy on its own port in front of the running app. /vibegarden is the garden; every other request,
// HMR websockets included, goes through to the app untouched. Nothing is
// added to the repository.
import { readFile, stat } from "node:fs/promises";
import { createServer, request as httpRequest } from "node:http";
import { connect } from "node:net";
import { join, resolve } from "node:path";
import { appLocation, BASE, createHost, isLoopbackAddress, isLoopbackHost } from "./core.mjs";
import { defaultOut } from "../suite-paths.mjs";

const USUAL_PORTS = [5173, 3000, 4321, 8080, 8000, 5174];
const HEALTH_MS = 2000;

export function localTarget(value) {
  const url = new URL(value);
  if (url.protocol !== "http:" || !isLoopbackHost(url.host) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("--url needs a local HTTP origin, for example http://localhost:5173");
  }
  return url;
}

// Whether something answers on a port
export const answers = (host, port) => new Promise((done) => {
  const socket = connect({ host, port });
  const end = (ok) => { socket.destroy(); done(ok); };
  socket.setTimeout(500, () => end(false));
  socket.once("connect", () => end(true));
  socket.once("error", () => end(false));
});

// Whether a Vibegarden answers at this origin's /vibegarden/: the app's own
// dev server after `vibegarden init`, or the live garden's proxy
export const servesGarden = (origin) => fetch(`${origin}${BASE}/`, { signal: AbortSignal.timeout(3000) })
  .then(async (answer) => answer.ok && /Vibegarden<\/title>/.test(await answer.text()), () => false);

// The port the app's own setup names: server.port in vite.config, else
// --port or -p in its dev script. Read as text, as init reads the port
const VITE_CONFIGS = ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"];
export async function configuredPort(dir) {
  const text = (name) => readFile(join(dir, name), "utf8").catch(() => "");
  for (const name of VITE_CONFIGS) {
    const port = (await text(name)).match(/server\s*:\s*\{[^}]*?\bport\s*:\s*(\d+)/)?.[1];
    if (port) return Number(port);
  }
  let scripts = {};
  try { scripts = JSON.parse(await text("package.json")).scripts ?? {}; } catch {}
  const port = Object.entries(scripts).filter(([name]) => /^dev\b/.test(name)).map(([, script]) => script.match(/(?:--port|-p)[ =]+(\d+)/)?.[1]).find(Boolean);
  return port ? Number(port) : null;
}

// The app's address: --url, else the port its setup names or the first usual
// dev port that answers; when none answers, the named port, else Vite's
export async function findApp(url, dir = process.cwd()) {
  if (url) return localTarget(url);
  return (await runningApp(dir)) ?? new URL(`http://localhost:${(await configuredPort(dir)) ?? USUAL_PORTS[0]}`);
}

// The app's dev server when one answers, else null. A port the app's setup
// names is the only one tried, so another app on a usual port is never taken
// for it; a folder with no package.json has no dev server to look for
export async function runningApp(dir = process.cwd()) {
  const named = await configuredPort(dir);
  if (named) return (await answers("localhost", named)) ? new URL(`http://localhost:${named}`) : null;
  if (!(await stat(join(dir, "package.json")).then(() => true, () => false))) return null;
  for (const port of USUAL_PORTS) if (await answers("localhost", port)) return new URL(`http://localhost:${port}`);
  return null;
}

const downText = (target) => `Your app isn't running at :${target.port || 80}`;
const downPage = (target) => `<!doctype html><meta charset="utf-8"><title>App not running</title><body style="font:16px/1.5 Georgia,serif;margin:4rem auto;max-width:36rem;color:#2b3328;background:#f4efe3"><h1 style="font-weight:normal">${downText(target)}</h1><p>Vibegarden tried ${target.origin}. Start your dev server, then reload. The garden is still at <a href="${BASE}/">${BASE}/</a>.</p></body>`;

export async function startProxy({ dir = process.cwd(), url = null, port = 5199, out = null, say = () => {} } = {}) {
  const { repo, app } = await appLocation(dir);
  const target = await findApp(url, app ? join(repo, app) : resolve(dir));
  const targetPort = Number(target.port || 80);
  if (targetPort === port) throw new Error("Choose a proxy port different from your app's port.");
  const host = createHost({ repo, app, out: out ?? defaultOut(repo), appUrl: () => target.origin });
  const targetHost = target.hostname.replace(/^\[|\]$/g, "");
  const sockets = new Set();
  const allowed = (req) => isLoopbackAddress(req.socket.remoteAddress) && isLoopbackHost(req.headers.host);

  const server = createServer((req, res) => {
    if (host.handleNode(req, res)) return;
    if (!allowed(req)) { res.writeHead(403); res.end(); return; }
    const upstream = httpRequest({ host: targetHost, port: targetPort, method: req.method, path: req.url, headers: { ...req.headers, host: target.host } }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.statusMessage, answer.headers);
      answer.pipe(res);
    });
    upstream.on("error", () => {
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(502, { "content-type": "text/html; charset=utf-8" });
      res.end(downPage(target));
    });
    req.pipe(upstream);
  });

  // Websockets (HMR): the upgrade request is written to the app as it came,
  // then both sockets are piped together
  server.on("upgrade", (req, socket, head) => {
    if (host.route({ path: new URL(req.url, "http://localhost").pathname }) || !allowed(req)) { socket.destroy(); return; }
    const upstream = connect({ host: targetHost, port: targetPort }, () => {
      const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i].toLowerCase() === "host" ? target.host : req.rawHeaders[i + 1]}`);
      upstream.write(lines.join("\r\n") + "\r\n\r\n");
      if (head?.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    // Either side hanging up, closing or failing closes both. An upgraded
    // socket allows half-open connections, so a hang-up is only an "end"
    const close = () => { upstream.destroy(); socket.destroy(); };
    for (const side of [upstream, socket]) for (const event of ["end", "close", "error"]) side.on(event, close);
  });

  // The garden says when the app is down, and stops saying it when it's back
  const check = async () => host.setNotice((await answers(targetHost, targetPort)) ? null : downText(target));
  try {
    await new Promise((done, fail) => { server.once("error", fail); server.listen(port, "127.0.0.1", done); });
  } catch (error) {
    host.close();
    throw error;
  }
  host.watchFolder(dir);
  await check();
  const health = setInterval(check, HEALTH_MS);
  health.unref?.();

  const address = `http://localhost:${server.address().port}`;
  say(`Live garden: ${address}${BASE}/`);
  say(`Your app, through the same address: ${address} → ${target.origin}`);
  return {
    address, target, host,
    close: () => new Promise((done) => {
      clearInterval(health);
      host.close();
      server.close(() => done());
      server.closeAllConnections?.();
      for (const socket of sockets) socket.destroy();
    }),
  };
}
