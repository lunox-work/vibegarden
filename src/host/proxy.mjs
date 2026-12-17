// The live garden a bare `vibegarden` keeps open at a terminal: for an app
// with no plugin, a proxy on its own port in front of the running app.
// /vibegarden is the garden; every other request, HMR websockets included,
// goes through to the app, its pages with the bubble's script line added
// (inject.mjs). Nothing is added to the repository.
import { readFile, realpath, stat } from "node:fs/promises";
import { createServer, request as httpRequest } from "node:http";
import { connect } from "node:net";
import { forwardUpgrade, passOn, tiedTo } from "./forward.mjs";
import { join, resolve, sep } from "node:path";
import { listeners } from "./listeners.mjs";
import { appLocation, BASE, createHost, isLoopbackAddress, isLoopbackHost } from "./core.mjs";
import { outFor, VITE_CONFIGS } from "../suite-paths.mjs";
import { injectBubble } from "./inject.mjs";

const USUAL_PORTS = [5173, 3000, 4321, 8080, 8000, 5174];
const HEALTH_MS = 2000;

function localTarget(value) {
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

// server.port in a Vite config's text, or null: the port of the server
// block itself, read past the blocks inside it (proxy: { … }, hmr: { … })
export function serverPort(text) {
  for (const found of text.matchAll(/\bserver\s*:\s*\{/g)) {
    let depth = 1, own = "";
    for (let i = found.index + found[0].length; i < text.length && depth; i++) {
      const c = text[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (depth === 1) own += c;
    }
    const port = own.match(/\bport\s*:\s*(\d+)/)?.[1];
    if (port) return Number(port);
  }
  return null;
}

// The port the app's own setup names: server.port in vite.config, else
// --port or -p in its dev script. Read as text
export async function configuredPort(dir) {
  const text = (name) => readFile(join(dir, name), "utf8").catch(() => "");
  for (const name of VITE_CONFIGS) {
    const port = serverPort(await text(name));
    if (port) return port;
  }
  let scripts = {};
  try { scripts = JSON.parse(await text("package.json")).scripts ?? {}; } catch {}
  const port = Object.entries(scripts).filter(([name]) => /^dev\b/.test(name)).map(([, script]) => script.match(/(?:--port|-p)[ =]+(\d+)/)?.[1]).find(Boolean);
  return port ? Number(port) : null;
}

// The app's address: --url, else the running dev server `runningApp` finds;
// when none answers, the named port, else Vite's
export async function findApp(url, dir = process.cwd()) {
  if (url) return localTarget(url);
  return (await runningApp(dir)) ?? new URL(`http://localhost:${(await configuredPort(dir)) ?? USUAL_PORTS[0]}`);
}

const within = (path, home) => path === home || path.startsWith(home.endsWith(sep) ? home : home + sep);
// A garden's own proxy (a bare `vibegarden` kept live) works in the app's
// folder too, and is never the app
const isGarden = (command) => /(^|[\s/\\])vibegarden(\.mjs)?(\s|$)/.test(command ?? "");
// A port a container forwards is owned by its runtime, whose folder says
// nothing of the app
const isContainer = (command) => /docker|vpnkit|colima|orbstack|podman|lima/i.test(command ?? "");

// How well a port of the app's own process answers as the app: a page first,
// then any answer (a live frame's port or an HMR socket answers 4xx), then
// the port the setup names, the usual ports in order, the lowest
async function rank(port, named) {
  const answer = await fetch(`http://localhost:${port}/`, { redirect: "manual", signal: AbortSignal.timeout(HEALTH_MS) }).catch(() => null);
  const page = answer && answer.status < 400 && /html/.test(answer.headers.get("content-type") ?? "");
  await answer?.body?.cancel().catch(() => {});
  const usual = USUAL_PORTS.indexOf(port);
  return [page ? 0 : answer && answer.status < 400 ? 1 : 2, port === named ? 0 : 1, usual < 0 ? USUAL_PORTS.length : usual, port];
}
const before = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };

// The app's dev server when one answers, else null. First the server whose
// process works in the app's folder, on whatever port it chose (the lab's
// app runs on 5240 whatever its config says); then, where the processes
// can't be read, the port the setup names, else the usual ones. A port whose
// owner works in another folder is never taken for the app. A folder with
// no package.json and no named port has no dev server to look for.
// `opts.servers` stands in for `listeners()` in tests (null: unknown)
export async function runningApp(dir = process.cwd(), opts = {}) {
  const named = await configuredPort(dir);
  if (!named && !(await stat(join(dir, "package.json")).then(() => true, () => false))) return null;
  const servers = "servers" in opts ? opts.servers : await listeners();
  const home = await realpath(resolve(dir)).catch(() => resolve(dir));
  const own = (servers ?? []).filter((s) => s.cwd && within(s.cwd, home) && s.pid !== process.pid && !isGarden(s.command));
  const ports = [...new Set(own.map((s) => s.port))];
  if (ports.length) {
    const ranked = await Promise.all(ports.map(async (port) => ({ port, rank: await rank(port, named) })));
    ranked.sort((a, b) => before(a.rank, b.rank));
    if (ranked[0].rank[0] < 2) return new URL(`http://localhost:${ranked[0].port}`);
  }
  const elsewhere = (port) => (servers ?? []).some((s) => s.port === port && (isGarden(s.command)
    || (s.cwd && s.cwd !== "/" && !within(s.cwd, home) && !isContainer(s.command))));
  for (const port of named ? [named] : USUAL_PORTS) {
    if (!elsewhere(port) && await answers("localhost", port)) return new URL(`http://localhost:${port}`);
  }
  return null;
}

const downText = (target) => `Your app isn't running at :${target.port || 80}`;
const downPage = (target) => `<!doctype html><meta charset="utf-8"><title>App not running</title><body style="font:16px/1.5 system-ui,sans-serif;margin:4rem auto;max-width:36rem;color:#2b3328;background:#f4efe3"><h1 style="font-weight:normal">${downText(target)}</h1><p>Vibegarden tried ${target.origin}. Start your dev server, then reload. The garden is still at <a href="${BASE}/">${BASE}/</a>.</p></body>`;

// openSignin: how a sign-in window opens (src/signin.mjs); a test passes its
// own, which types where a person would. garden: one already reading the
// app (the command's own, with its --config journeys), which the host keeps
// and closes; its appUrl should name the target
export async function startProxy({ dir = process.cwd(), url = null, port = 5199, out = null, say = () => {}, openSignin = undefined, garden = null } = {}) {
  const { repo, app } = await appLocation(dir);
  const target = await findApp(url, app ? join(repo, app) : resolve(dir));
  const targetPort = Number(target.port || 80);
  if (targetPort === port) throw new Error("Choose a proxy port different from your app's port.");
  const host = createHost({ repo, app, out: out ?? await outFor(dir), appUrl: () => target.origin, openSignin, ...(garden ? { garden } : {}) });
  const targetHost = target.hostname.replace(/^\[|\]$/g, "");
  const sockets = new Set();
  const allowed = (req) => isLoopbackAddress(req.socket.remoteAddress) && isLoopbackHost(req.headers.host);

  const server = createServer((req, res) => {
    if (host.handleNode(req, res)) return;
    if (!allowed(req)) { res.writeHead(403); res.end(); return; }
    // A page gets the bubble, asked of the app uncompressed so it can be
    const headers = { ...req.headers, host: target.host };
    if (injectBubble(req, res)) delete headers["accept-encoding"];
    const upstream = tiedTo(httpRequest({ host: targetHost, port: targetPort, method: req.method, path: req.url, headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.statusMessage, answer.headers);
      passOn(answer, res);
    }), res);
    upstream.on("error", () => {
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(502, { "content-type": "text/html; charset=utf-8" });
      res.end(downPage(target));
    });
    req.pipe(upstream);
  });

  // Websockets (HMR) go to the app as they came, with the app's own Host
  server.on("upgrade", (req, socket, head) => {
    if (host.route({ path: new URL(req.url, "http://localhost").pathname }) || !allowed(req)) { socket.destroy(); return; }
    forwardUpgrade(req, socket, head, { host: targetHost, port: targetPort, header: (name, value) => (name === "host" ? target.host : value) });
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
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
    // Settled once the host's work in flight has ended too (host.close)
    close: async () => {
      clearInterval(health);
      const ended = host.close();
      const shut = new Promise((done) => { server.close(() => done()); });
      server.closeAllConnections?.();
      for (const socket of sockets) socket.destroy();
      await Promise.all([ended, shut]);
    },
  };
}
