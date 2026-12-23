// The live garden a bare `vibegarden` keeps open at a terminal: for an app
// with no plugin, a proxy on its own port in front of the running app.
// /vibegarden is the garden; every other request, HMR websockets included,
// goes through to the app, its pages with the bubble's script line added
// (inject.mjs). Nothing is added to the repository.
import { readFile, realpath } from "node:fs/promises";
import { createServer, request as httpRequest } from "node:http";
import { connect } from "node:net";
import { forwardUpgrade, passOn, tiedTo } from "./forward.mjs";
import { join, resolve, sep } from "node:path";
import { listeners } from "./listeners.mjs";
import { appLocation, BASE, createHost, gardenId, isLoopbackAddress, isLoopbackHost } from "./core.mjs";
import { outFor, VITE_CONFIGS } from "../suite-paths.mjs";
import { injectBubble } from "./inject.mjs";
import { exists } from "../util.mjs";

const USUAL_PORTS = [5173, 3000, 4321, 8080, 8000, 5174];
const HEALTH_MS = 2000;
// Checks in a row an app that was answering may miss before the garden says
// it isn't running: one slow moment (a restart, a busy machine) is not that
export const MISSES = 3;
// And checks in a row that heard nothing at all, neither a connection nor a
// refusal, before it does: on a busy machine a connection to an app that is
// running can take longer than a check waits
export const SILENT = 5;

function localTarget(value) {
  const url = new URL(value);
  if (url.protocol !== "http:" || !isLoopbackHost(url.host) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("--url needs a local HTTP origin, for example http://localhost:5173");
  }
  return url;
}

// What a port says when asked: "up" (it took the connection), "refused"
// (nothing listens there: its own word, said at once) or "silent" (no word
// in time). A wait that ran out while this process was held up gives the
// loop one more turn first: the connection may be made already, only not
// heard yet, and a timer is heard before it. `localhost` is asked at both
// of its addresses, each by itself: a server listens on one of them, and
// Node's own pick between the two gives up on the right one when its turn
// comes late
const askedAt = (host, port, ms) => new Promise((done) => {
  const socket = connect({ host, port, autoSelectFamily: false });
  let over = false;
  const end = (said) => { if (over) return; over = true; socket.destroy(); done(said); };
  socket.setTimeout(ms, () => setImmediate(() => end("silent")));
  socket.once("connect", () => end("up"));
  socket.once("error", (error) => end(error?.code === "ETIMEDOUT" ? "silent" : "refused"));
});
export async function asked(host, port, ms = 500) {
  const words = await Promise.all((host === "localhost" ? ["127.0.0.1", "::1"] : [host]).map((at) => askedAt(at, port, ms)));
  return words.includes("up") ? "up" : words.every((word) => word === "refused") ? "refused" : "silent";
}
// Whether something answers on a port
export const answers = (host, port) => asked(host, port).then((said) => said === "up");

// Whether this machine lets a server have the port: one that nothing answers
// on can still be held, by another program's own connection out
export const canHave = (port) => new Promise((done) => {
  const server = createServer();
  server.once("error", () => done(false));
  server.listen(port, "127.0.0.1", () => server.close(() => done(true)));
});

// Whether a Vibegarden answers at this origin's /vibegarden/: the app's own
// dev server after `vibegarden init`, or the live garden's proxy
export const servesGarden = (origin) => fetch(`${origin}${BASE}/`, { signal: AbortSignal.timeout(3000) })
  .then(async (answer) => answer.ok && /Vibegarden<\/title>/.test(await answer.text()), () => false);

// Whether init put the garden in this app's dev server: the Next route, or
// the Vite plugin in its config. A run that finds the app's server not
// answering there says so as it starts the garden beside it (src/cli.mjs)
export async function setUpInside(dir) {
  const read = (path) => readFile(join(dir, path), "utf8").catch(() => null);
  for (const at of ["app", "src/app"]) for (const ext of ["ts", "js"]) if ((await read(`${at}/vibegarden/[[...path]]/route.${ext}`))?.includes("vibegarden/next")) return true;
  for (const name of VITE_CONFIGS) if ((await read(name))?.includes("vibegarden/vite")) return true;
  return false;
}

// Which app the garden at this origin is of: status.json's `garden`
// (gardenId), or null where it doesn't say (an older Vibegarden, a
// builder's preview, nothing there)
export const gardenAt = (origin) => fetch(`${origin}${BASE}/status.json`, { signal: AbortSignal.timeout(3000) })
  .then(async (answer) => (answer.ok ? (await answer.json()).garden ?? null : null)).then((id) => (typeof id === "string" ? id : null), () => null);

// Whether the garden at this origin is this app's own: one that answers and
// names the same app. One that names none (an older Vibegarden) isn't known
// to be, and is never opened as this app's
export async function ownGardenAt(origin, dir = process.cwd()) {
  if (!(await servesGarden(origin))) return false;
  const { repo, app } = await appLocation(dir);
  return (await gardenAt(origin)) === await gardenId(repo, app);
}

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

// What a port that serves no pages says of itself: the garden's live frame
// answers 421 to a name that isn't its own, and a websocket's port (HMR) 426
const NOT_PAGES = new Set([421, 426]);
// How well a port of the app's own process answers as the app: a page first,
// then any other good answer, then whatever else it answers (an app whose
// home is missing, behind a sign-in or broken is still the app), and last a
// port that says it serves no pages or says nothing; then the port the setup
// names, the usual ports in order, the lowest
async function rank(origin, port, named) {
  const answer = await fetch(`${origin}/`, { redirect: "manual", signal: AbortSignal.timeout(HEALTH_MS) }).catch(() => null);
  const page = answer && answer.status < 400 && /html/.test(answer.headers.get("content-type") ?? "");
  await answer?.body?.cancel().catch(() => {});
  const usual = USUAL_PORTS.indexOf(port);
  return [page ? 0 : !answer || NOT_PAGES.has(answer.status) ? NO_ANSWER : answer.status < 400 ? 1 : 2, port === named ? 0 : 1, usual < 0 ? USUAL_PORTS.length : usual, port];
}
const NO_ANSWER = 3;
const before = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };

// Where a port of the app's own process is asked: localhost, the name the
// person's browser uses, unless another process listens on the same port
// too (one on 127.0.0.1, another on every interface: localhost may reach
// either). Then the address the app's own listener is bound to; and for one
// bound to every interface, the loopback address the other doesn't hold.
// Where neither says, localhost
export function originOf(port, own, servers) {
  const mine = new Set(own.filter((s) => s.port === port).map((s) => s.pid));
  const hosts = (list) => [...new Set(list.map((s) => s.host).filter(Boolean))];
  const ours = hosts(own.filter((s) => s.port === port)), theirs = hosts((servers ?? []).filter((s) => s.port === port && !mine.has(s.pid)));
  let name = "localhost";
  if (theirs.length && ours.length) {
    const exact = ours.filter((h) => h !== "*" && !theirs.includes(h));
    if (exact.length) name = exact.includes("127.0.0.1") ? "127.0.0.1" : exact[0];
    else if (ours.includes("*") && !theirs.includes("*")) name = ["127.0.0.1", "[::1]"].find((h) => !theirs.includes(h)) ?? name;
  }
  return `http://${name}:${port}`;
}

// The app's dev server when one answers, else null. First the server whose
// process works in the app's folder, on whatever port it chose (the lab's
// app runs on 5240 whatever its config says) and whatever status its home
// answers; then, where the processes
// can't be read, the port the setup names, else the usual ones. A port whose
// owner works in another folder is never taken for the app. A folder with
// no package.json and no named port has no dev server to look for.
// `opts.servers` stands in for `listeners()` in tests (null: unknown)
export async function runningApp(dir = process.cwd(), opts = {}) {
  const named = await configuredPort(dir);
  if (!named && !(await exists(join(dir, "package.json")))) return null;
  const servers = "servers" in opts ? opts.servers : await listeners();
  const home = await realpath(resolve(dir)).catch(() => resolve(dir));
  const own = (servers ?? []).filter((s) => s.cwd && within(s.cwd, home) && s.pid !== process.pid && !isGarden(s.command));
  const ports = [...new Set(own.map((s) => s.port))];
  if (ports.length) {
    const ranked = await Promise.all(ports.map(async (port) => { const origin = originOf(port, own, servers); return { origin, rank: await rank(origin, port, named) }; }));
    ranked.sort((a, b) => before(a.rank, b.rank));
    if (ranked[0].rank[0] < NO_ANSWER) return new URL(ranked[0].origin);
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
// and closes; its appUrl should name the target.
// The target: `url` is an address the caller names, and the proxy stays on
// it. With none, the app is looked for (`at`: where the caller already found
// it, else findApp), and looked for again while it isn't answering: a dev
// server that came up on another port is moved to, with no restart.
// onTarget(origin) hears every move; without one the host's garden is told.
// running: how the app is looked for again (runningApp); healthMs: how often;
// ask: how its port is asked (asked), for tests
export async function startProxy({ dir = process.cwd(), url = null, at = null, port = 5199, out = null, say = () => {}, openSignin = undefined, garden = null, onTarget = null, running = runningApp, healthMs = HEALTH_MS, ask = asked } = {}) {
  const { repo, app } = await appLocation(dir);
  const appDir = app ? join(repo, app) : resolve(dir);
  let target = url || !at ? await findApp(url, appDir) : localTarget(String(at));
  const follows = !url;
  const portOf = (to) => Number(to.port || 80);
  if (portOf(target) === port) throw new Error("Choose a proxy port different from your app's port.");
  const host = createHost({ repo, app, out: out ?? await outFor(dir), appUrl: () => target.origin, fronts: true, openSignin, ...(garden ? { garden } : {}) });
  onTarget ??= (origin) => host.garden?.appAt?.(origin);
  const hostOf = (to) => to.hostname.replace(/^\[|\]$/g, "");
  const sockets = new Set();
  const allowed = (req) => isLoopbackAddress(req.socket.remoteAddress) && isLoopbackHost(req.headers.host);

  const server = createServer((req, res) => {
    if (host.handleNode(req, res)) return;
    if (!allowed(req)) { res.writeHead(403); res.end(); return; }
    // A page gets the bubble, asked of the app uncompressed so it can be
    // Where the app is now: a request under way stays with the one it asked
    const to = target;
    const headers = { ...req.headers, host: to.host };
    if (injectBubble(req, res)) delete headers["accept-encoding"];
    const upstream = tiedTo(httpRequest({ host: hostOf(to), port: portOf(to), method: req.method, path: req.url, headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.statusMessage, answer.headers);
      passOn(answer, res);
    }), res);
    upstream.on("error", () => {
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(502, { "content-type": "text/html; charset=utf-8" });
      res.end(downPage(to));
    });
    req.pipe(upstream);
  });

  // Websockets (HMR) go to the app as they came, with the app's own Host
  server.on("upgrade", (req, socket, head) => {
    if (host.route({ path: new URL(req.url, "http://localhost").pathname }) || !allowed(req)) { socket.destroy(); return; }
    const to = target;
    forwardUpgrade(req, socket, head, { host: hostOf(to), port: portOf(to), header: (name, value) => (name === "host" ? to.host : value) });
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });

  // The garden says when the app is down, and stops saying it when it's
  // back. An app that was answering is said to be down after MISSES checks
  // in a row were refused, or SILENT in a row got no answer of either kind
  // (a busy machine alone is not an app that stopped: the lane in hand
  // would be cut for it), and one answer clears it; an app that never
  // answered is said so from the first refusal. While it is said, every
  // check looks for the app again and moves to where it answers now
  let address = null, closed = false, checking = false, everUp = false, down = false, misses = 0, refusals = 0;
  const up = () => ask(hostOf(target), portOf(target));
  // A garden that has the method hears it, with where the app is now
  // (appGone, or appDown as one may name it; appBack)
  const told = (...names) => { try { const heard = names.map((n) => host.garden?.[n]).find((f) => typeof f === "function"); if (heard) Promise.resolve(heard.call(host.garden, target.origin)).catch(() => {}); } catch {} };
  async function moved() {
    if (!follows) return false;
    const found = await Promise.resolve().then(() => running(appDir)).catch(() => null);
    if (closed || !found || found.origin === target.origin || portOf(found) === server.address()?.port) return false;
    target = found;
    host.setApp(target.origin);
    try { await onTarget(target.origin); } catch {}
    if (address) say(`Your app, through the same address: ${address} → ${target.origin}`);
    return true;
  }
  const check = async () => {
    if (checking || closed) return;
    checking = true;
    try {
      let word = await up();
      if (word !== "up" && (down || !everUp) && await moved()) word = await up();
      if (closed) return;
      const ok = word === "up";
      // The garden is told at the moment the answer changes: it stops asking
      // an app that is gone, and takes up what it left when the app is back
      const was = down;
      // Back is said at every answer: a garden that found the app gone by
      // itself, sooner than three misses here, takes it up at once (it does
      // nothing where it never thought the app down)
      if (ok) { misses = 0; refusals = 0; down = false; everUp = true; host.setNotice(null); told("appBack"); }
      else {
        misses++;
        if (word === "refused") refusals++;
        if (refusals >= MISSES || misses >= SILENT || (!everUp && word === "refused")) { down = true; host.setNotice(downText(target)); if (!was) told("appGone", "appDown"); }
      }
    } finally { checking = false; }
  };
  try {
    await new Promise((done, fail) => { server.once("error", fail); server.listen(port, "127.0.0.1", done); });
  } catch (error) {
    host.close();
    throw error;
  }
  host.watchFolder(dir);
  host.setApp(target.origin);
  await check();
  const health = setInterval(check, healthMs);
  health.unref?.();

  address = `http://localhost:${server.address().port}`;
  say(`Live garden: ${address}${BASE}/`);
  say(`Your app, through the same address: ${address} → ${target.origin}`);
  return {
    address, host,
    // Where the app is now
    get target() { return target; },
    // One look at whether the app answers, as the timer takes it
    check,
    // Settled once the host's work in flight has ended too (host.close)
    close: async () => {
      closed = true;
      clearInterval(health);
      const ended = host.close();
      const shut = new Promise((done) => { server.close(() => done()); });
      server.closeAllConnections?.();
      for (const socket of sockets) socket.destroy();
      await Promise.all([ended, shut]);
    },
  };
}
