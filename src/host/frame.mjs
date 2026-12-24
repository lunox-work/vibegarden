// The live frame's proxy: an open page in the garden shows the running app
// in a frame, signed in as the open journey. Each journey has
// its own host name under .localhost (guest.localhost:<port>,
// member.localhost:<port>), so its cookies and storage are its own: never
// the person's own sign-in at the app's address, and never another journey's.
//
// Every request goes to the app with the app's own Host (and Origin and
// Referer), HMR websockets included, so a code change reloads the frame. A
// redirect to the app's address comes back to the journey's, and a cookie's
// Domain is dropped so it stays on the journey's host. A journey's saved
// sign-in (vibegarden signin) is put in place on its first page: its cookies
// go to the app with that very request, so a page the server draws, or a
// check that would redirect, already knows who is asking, and to the browser
// by Set-Cookie with whatever the app answers, a redirect included;
// localStorage, IndexedDB and sessionStorage by src/frame-seed.js, which goes first in
// every page's <head>. The app refreshes its session in the frame: a cookie its server
// renews is written into the saved sign-in here, and the seed script sends
// each change of its storage back for the same, so the frame and the
// pictures stay on one session. A sign-in copied from
// the person's own browser (src/host/take.mjs) is theirs to renew: its frame
// drops every renewal, writes nothing back, and is seeded again whenever
// the copy changes.
//
// Only this machine: it listens on the loopback addresses alone, and answers
// only a Host of <journey>.localhost:<its port> for a journey it knows, so a
// page on another site that points its own name here gets nothing.
// Spec: docs/specs/2026-12-12-live-frame-design.md
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";
import { ownServer } from "./ahead.mjs";
import { forwardUpgrade, isLoopbackAddress, passOn, tiedTo } from "./forward.mjs";
import { cookieFits, savedOrigin, savedRoles, savedSince, updateSaved } from "../signin.mjs";
import { collectParts } from "../elements.mjs";
import { PART_CAP } from "../notes.mjs";

export const SEED_PATH = "/__vibegarden/seed";
export const SEED_COOKIE = "__vibegarden_seeded";
export const VISITOR = "guest";
const HOST = /^([a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?)\.localhost:(\d+)$/i;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const MAX_BODY = 256 * 1024;

let seedSource = null;
const seedScript = () => (seedSource ??= readFile(new URL("../frame-seed.js", import.meta.url), "utf8"));
const attr = (text) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const readJson = (path) => readFile(path, "utf8").then(JSON.parse, () => null);

const cookieNames = (header) => String(header ?? "").split(/;\s*/).filter(Boolean).map((part) => [part.split("=")[0].trim(), part]);
// The browser's Cookie header with the saved ones over it: what the browser
// would send had they been in it. path: an earlier sign-in's never wins
function withCookies(header, cookies, path) {
  const fits = cookies.filter((c) => { const at = c.path || "/"; return at === "/" || path === at || path.startsWith(at.endsWith("/") ? at : `${at}/`); });
  const names = new Set(fits.map((c) => c.name));
  return [...cookieNames(header).filter(([name]) => !names.has(name)).map(([, part]) => part), ...fits.map((c) => `${c.name}=${c.value}`)].join("; ");
}
// The sign-in's own cookies an answer renews: one it holds, given another
// value. One taken away (a sign-out in the frame) stays in the saved sign-in
function renewed(lines, cookies) {
  const out = [];
  for (const line of lines ?? []) {
    const [pair, ...attrs] = line.split(/;\s*/), eq = pair.indexOf("="), name = pair.slice(0, eq), value = pair.slice(eq + 1);
    const was = cookies.find((c) => c.name === name), attr = (key) => attrs.find((a) => a.toLowerCase().startsWith(`${key}=`))?.slice(key.length + 1);
    if (!was || !value || value === was.value) continue;
    const age = attr("max-age"), until = age !== undefined ? Date.now() + Number(age) * 1000 : attr("expires") ? Date.parse(attr("expires")) : null;
    if (until !== null && !(until > Date.now())) continue;
    out.push({ name, value, expires: until === null ? -1 : Math.round(until / 1000) });
  }
  return out;
}
// A saved cookie as a Set-Cookie line for the journey's host: host-only
function setCookieOf(c) {
  const parts = [`${c.name}=${c.value}`, `Path=${c.path || "/"}`];
  if (c.expires > 0) parts.push(`Expires=${new Date(c.expires * 1000).toUTCString()}`);
  if (c.httpOnly) parts.push("HttpOnly");
  if (c.secure) parts.push("Secure");
  if (c.sameSite) parts.push(`SameSite=${c.sameSite}`);
  return parts.join("; ");
}

// What a journey's saved sign-in holds for the app at appOrigin, and
// whether the frame can use it. Its IndexedDB (dbs, where Firebase keeps a
// session) is put in place by frame-seed.js too, before the app's scripts
// run, and its sessionStorage (session, where an app keeps its token for
// the tab alone), so only a sign-in that can't be read is unusable
export async function frameSignin(file, appOrigin) {
  const state = file ? await readJson(file) : null;
  if (!state) return { usable: !file, cookies: [], storage: [], dbs: [], session: [] };
  const hostname = new URL(appOrigin).hostname;
  const cookies = (state.cookies ?? []).filter((c) => cookieFits(c, hostname));
  const origin = savedOrigin(state, appOrigin);
  const storage = (origin?.localStorage ?? []).map(({ name, value }) => ({ name, value }));
  const dbs = origin?.indexedDB ?? [];
  const session = (origin?.sessionStorage ?? []).filter((e) => typeof e?.name === "string" && typeof e.value === "string").map(({ name, value }) => ({ name, value }));
  return { usable: true, cookies, storage, dbs, session, ...(state.account ? { account: state.account } : {}) };
}

// target(): the app's origin, or null while it has none. sessions(): the
// saved sign-ins, as savedRoles gives them
export function createFrameProxy({ repo, target, sessions = () => savedRoles(repo), save = (name, origin, entries, cookies) => updateSaved(repo, name, origin, entries, cookies) } = {}) {
  const parents = new Set();
  const servers = [];
  // One write into a saved sign-in at a time: each reads it whole first
  let saving = Promise.resolve();
  const keep = (...args) => { const done = saving.then(() => save(...args)); saving = done.catch(() => {}); return done; };
  let port = null;

  async function journeys() {
    return [{ name: VISITOR, storageState: null }, ...(await sessions()).filter((s) => s.name !== VISITOR)];
  }
  // The journey a request is for, from its Host; null for anything else
  async function journeyOf(req) {
    if (!isLoopbackAddress(req.socket?.remoteAddress)) return null;
    const match = HOST.exec(req.headers.host ?? "");
    if (!match || Number(match[2]) !== port) return null;
    return (await journeys()).find((j) => j.name === match[1].toLowerCase()) ?? null;
  }

  // The app's address in a header, wherever the frame's address stands
  const toApp = (value, frameOrigin, app) => (typeof value === "string" && value.startsWith(frameOrigin) ? app.origin + value.slice(frameOrigin.length) : value);
  // And the frame's in place of the app's, on any loopback name for its port
  function toFrame(value, frameOrigin, app) {
    if (typeof value !== "string") return value;
    try {
      const u = new URL(value);
      if (LOOPBACK.has(u.hostname) && (u.port || "80") === (app.port || "80")) return frameOrigin + value.slice(u.origin.length);
    } catch {}
    return value;
  }

  async function seedBack(req, res, journey, app) {
    const done = (status, text = "") => { res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }); res.end(text); };
    if (req.method !== "POST") return done(405);
    if (!journey.storageState || journey.borrowed) return done(404);
    let size = 0;
    const chunks = [];
    for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) return done(413); chunks.push(chunk); }
    let entries;
    try { entries = JSON.parse(Buffer.concat(chunks).toString("utf8")).entries; } catch { return done(400); }
    if (!Array.isArray(entries) || !entries.every((e) => e && typeof e.name === "string" && (e.value === null || typeof e.value === "string"))) return done(400);
    try { await keep(journey.name, app.origin, entries); } catch { return done(500); }
    return done(204);
  }

  async function handle(req, res) {
    const journey = await journeyOf(req);
    if (!journey) { res.writeHead(421, { "content-type": "text/plain; charset=utf-8" }); res.end("Vibegarden's live frame answers only on this machine."); return; }
    const appOrigin = await target();
    if (!appOrigin) { res.writeHead(502, { "content-type": "text/plain; charset=utf-8" }); res.end("Your app isn't running."); return; }
    const app = new URL(appOrigin);
    const frameOrigin = `http://${req.headers.host}`;
    const url = new URL(req.url, frameOrigin);
    if (url.pathname === SEED_PATH) return seedBack(req, res, journey, app);

    const headers = { ...req.headers, host: app.host, "accept-encoding": "identity" };
    for (const name of ["origin", "referer"]) if (headers[name]) headers[name] = toApp(headers[name], frameOrigin, app);
    // The journey's saved sign-in, and whether this browser has it: a
    // borrowed copy is put in place again each time it changes, the
    // person's own once, and again after they sign in anew
    const signin = journey.storageState ? await frameSignin(journey.storageState, app.origin) : { cookies: [], storage: [], dbs: [], session: [] };
    const stamp = journey.borrowed ? createHash("sha256").update(JSON.stringify([signin.cookies.map((c) => [c.name, c.value]), signin.storage, ...(signin.dbs.length || signin.session.length ? [signin.dbs] : []), ...(signin.session.length ? [signin.session] : [])])).digest("hex").slice(0, 12)
      : journey.storageState ? await savedSince(journey.storageState) ?? "1" : null;
    const seeded = !stamp || cookieNames(req.headers.cookie).some(([, part]) => part === `${SEED_COOKIE}=${stamp}`);
    if (!seeded && signin.cookies.length) headers.cookie = withCookies(req.headers.cookie, signin.cookies, url.pathname);
    const upstream = httpRequest({ host: app.hostname.replace(/^\[|\]$/g, ""), port: Number(app.port || 80), method: req.method, path: req.url, headers }, async (answer) => {
      const out = { ...answer.headers };
      if (out.location) out.location = toFrame(out.location, frameOrigin, app);
      if (out["set-cookie"]) out["set-cookie"] = out["set-cookie"].map((line) => line.replace(/;\s*domain=[^;]*/gi, ""));
      if (stamp && seeded && !journey.borrowed) {
        const fresh = renewed(out["set-cookie"], signin.cookies);
        if (fresh.length) keep(journey.name, app.origin, [], fresh).catch(() => {});
      }
      // Put in place with the first page, or with a redirect from it: the
      // saved ones first, so one the app renews in the same answer wins
      const page = /^(?:document|iframe|frame)$/.test(req.headers["sec-fetch-dest"] ?? "") || /^text\/html/i.test(out["content-type"] ?? "");
      if (!seeded && req.method === "GET" && (page || out.location)) {
        out["set-cookie"] = [...signin.cookies.map(setCookieOf), ...(out["set-cookie"] ?? []), `${SEED_COOKIE}=${stamp}; Path=/; SameSite=Lax`];
      }
      const html = req.method === "GET" && /^text\/html/i.test(out["content-type"] ?? "") && !out["content-encoding"];
      if (!html) { res.writeHead(answer.statusCode ?? 502, answer.statusMessage, out); passOn(answer, res); return; }
      try {
        const chunks = [];
        for await (const chunk of answer) chunks.push(chunk);
        const config = { journey: journey.name, storage: journey.storageState ? signin.storage : [], ...(signin.dbs.length ? { dbs: signin.dbs } : {}), ...(journey.storageState && signin.session.length ? { session: signin.session } : {}), seed: stamp, post: journey.storageState && !journey.borrowed ? SEED_PATH : null, ...(journey.borrowed ? { renew: false } : {}), parents: [...parents], cap: PART_CAP };
        // The parts collector the picture browser runs, for Edit page
        const tag = `<script data-vibegarden="${attr(JSON.stringify(config))}">(() => { const collectParts = ${collectParts.toString()};\n${await seedScript()}\n})();</script>`;
        const page = Buffer.concat(chunks).toString("utf8");
        const head = /<head(?:\s[^>]*)?>/i.exec(page);
        const body = head ? page.slice(0, head.index + head[0].length) + tag + page.slice(head.index + head[0].length) : tag + page;
        delete out["content-length"];
        delete out["transfer-encoding"];
        // The app's own policy would refuse the seed script, and a frame ancestor rule the garden
        delete out["content-security-policy"];
        delete out["x-frame-options"];
        out["cache-control"] = "no-store";
        res.writeHead(answer.statusCode ?? 200, answer.statusMessage, out);
        res.end(body);
      } catch {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      }
    });
    tiedTo(upstream, res);
    upstream.on("error", () => {
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      res.end("Your app isn't running.");
    });
    req.pipe(upstream);
  }

  async function upgrade(req, socket, head) {
    const journey = await journeyOf(req).catch(() => null);
    const appOrigin = journey && (await target());
    if (!journey || !appOrigin) { socket.destroy(); return; }
    const app = new URL(appOrigin), frameOrigin = `http://${req.headers.host}`;
    forwardUpgrade(req, socket, head, {
      host: app.hostname.replace(/^\[|\]$/g, ""), port: Number(app.port || 80),
      header: (name, value) => (name === "host" ? app.host : name === "origin" ? toApp(value, frameOrigin, app) : value),
    });
  }

  function serve() {
    // Its own: a Next dev server's garden answered ahead (ahead.mjs) leaves
    // it alone, so the app's pages pass through it whole, bubble and all
    const server = ownServer(createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); }); }));
    server.on("upgrade", (req, socket, head) => { upgrade(req, socket, head).catch(() => socket.destroy()); });
    servers.push(server);
    return server;
  }
  const listen = (server, host, at) => new Promise((done, fail) => { server.once("error", fail); server.listen(at, host, () => { server.off("error", fail); done(); }); });

  let starting = null;
  return {
    // Listening on a free port, on 127.0.0.1 and, where it can, ::1 too
    // (a browser may try either for a name under .localhost)
    start() {
      return (starting ??= (async () => {
        const first = serve();
        await listen(first, "127.0.0.1", 0);
        port = first.address().port;
        await listen(serve(), "::1", port).catch(() => { servers.pop(); });
        return port;
      })());
    },
    get port() { return port; },
    // A garden page at this origin may hear from the frames
    allowParent(origin) { parents.add(origin); },
    // An address in a frame as the app's own, or null for one that is
    // neither a frame's nor the app's: a module the host may read
    appUrlOf(url, appOrigin) {
      let u;
      try { u = new URL(url); } catch { return null; }
      const app = new URL(appOrigin);
      if (u.origin === app.origin) return u.href;
      const match = HOST.exec(u.host);
      if (u.protocol !== "http:" || !match || Number(match[2]) !== port) return null;
      return app.origin + u.pathname + u.search;
    },
    // Each journey a frame can show, and whether its sign-in can be used
    async journeys(appOrigin) {
      return Promise.all((await journeys()).map(async (j) => ({ name: j.name, usable: (await frameSignin(j.storageState, appOrigin)).usable })));
    },
    close() {
      for (const server of servers) { server.close(); server.closeAllConnections?.(); }
      servers.length = 0;
    },
  };
}
