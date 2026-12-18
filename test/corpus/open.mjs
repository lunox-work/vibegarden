// Tier 1, and the demo suite's runner: an app through the real garden
// (createGarden with no history), served by its own dev server against a
// backend that knows nobody, its pictures and its demo logins taken.
//
// tryApp(app, options) is what npm run test:demo runs on its small apps
// (test/demo/run.mjs), served by Vite in this process with the libraries in
// out/demo/packages. The corpus gives it serve (devServer below: the app's
// own dev script, in a process of its own on made-up settings), a view of
// one shared browser, a limit on the pages pictured and a deadline.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, "C. A corpus"
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { demoToken } from "../../src/demo/account.mjs";
import { CLERK_KEY, DEMO_SECRET, madeUp, serverOf, settingsOf } from "../../src/demo/copy.mjs";
import { createGarden } from "../../src/garden.mjs";
import { NO_LAST_WAYS } from "../../src/signin-ways.mjs";
import { keptProcess } from "../../src/kept-process.mjs";
import { readPictures } from "../../src/pictures.mjs";
import { freePort } from "../../src/util.mjs";

// The made-up token's last part, wherever it is sent
export const MARK = demoToken({ role: "user" }, null).split(".").at(-1);
// Clerk's script for a visitor: nobody signed in
const CLERK = `window.Clerk = { version: "5.0.0", loaded: false, status: "loading", client: { sessions: [] }, session: null, user: null, organization: null, async load() { this.loaded = true; this.status = "ready"; for (const f of this.heard) f(this); }, heard: new Set(), addListener(f) { this.heard.add(f); f(this); return () => this.heard.delete(f); }, on(e, f, o) { if (o?.notify || this.loaded) f(this.status); }, off() {} };`;

// Who sent a request a backend heard: a browser, by its user agent, or
// the app's own server (Node's fetch sends sec-fetch-mode and the like too)
export const fromOf = (headers) => (/Mozilla|Chrome|Safari|Firefox/.test(headers["user-agent"] ?? "") ? "browser" : "server");

// Knows nobody: what it is asked is kept, to check nothing of the demo
// login reached it. "/rest/v1/" answers as Supabase does to a visitor: no rows
export async function backend() {
  const heard = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      heard.push({ method: req.method, url: req.url, from: fromOf(req.headers), demo: `${JSON.stringify(req.headers)}${body}${req.url}`.includes(MARK) || /00000000-0000-4000-8000/.test(body + req.url) });
      const cors = { "access-control-allow-origin": req.headers.origin ?? "*", "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*", "access-control-allow-methods": "*", "access-control-allow-credentials": "true", "content-type": "application/json" };
      if (req.method === "OPTIONS") { res.writeHead(204, cors); res.end(); return; }
      if (req.url.startsWith("/npm/@clerk/clerk-js")) { res.writeHead(200, { ...cors, "content-type": "text/javascript" }); res.end(CLERK); return; }
      const rows = req.url.startsWith("/rest/v1/");
      res.writeHead(rows ? 200 : 401, cors);
      res.end(rows ? "[]" : '{"message":"Unauthorized"}');
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}`, heard, close: () => { server.closeAllConnections?.(); server.close(); } };
}

// The small apps' own Vite, in this process
async function viteFor(app, { repo, modules, root, api, base }) {
  const vite = await import(pathToFileURL(join(modules, "vite/dist/node/index.js")));
  const react = (await import(pathToFileURL(join(modules, "@vitejs/plugin-react/dist/index.js")))).default;
  const vue = /"vue"/.test(await readFile(join(repo, "package.json"), "utf8"));
  // A repository whose own settings say where its pages are (client/)
  const own = root ? (await vite.loadConfigFromFile({ command: "serve", mode: "development" }, undefined, repo))?.config : null;
  const dev = await vite.createServer({ root: own?.root ? resolve(repo, own.root) : repo, logLevel: "silent", configFile: root ? ["js", "ts", "mjs"].map((e) => join(repo, `vite.config.${e}`)).find(existsSync) : false, cacheDir: join(base, ".vite"), plugins: root || vue ? [] : [react()], server: { port: 0, host: "127.0.0.1", ...(root ? {} : { proxy: { "/api": api.url } }), fs: { strict: false } } });
  await dev.listen();
  return { url: dev.resolvedUrls.local[0], close: () => dev.close() };
}

// Waits for the garden to have nothing under way. Returns false at the deadline
async function settled(garden, until) {
  for (let quiet = 0; quiet < 8;) {
    await delay(400);
    quiet = garden.picturing || !garden.leafed ? 0 : quiet + 1;
    if (Date.now() > until) return false;
  }
  return true;
}

// One app through the garden. root: an app already on disk with its own
// packages, in place of app.files. serve({ repo, api, base }): what serves
// it, { url, close }, in place of Vite here. gardenOptions: more for
// createGarden (launch, pictureLimit, app). copies: a demo login that needs
// a private copy of the app is asked for one. onGarden(garden): told of it
// before it starts. inspect(...): what else is
// read off the garden before it closes. sessions: where saved sign-ins go,
// null to leave VIBEGARDEN_SESSIONS as it is. keepLate: a garden that never
// settled is read as it stands (late: true), not an error.
// Returns { opened, demo, ways, wrong, late, more }
export async function tryApp(app, { modules = null, root = null, log = () => {}, serve = null, gardenOptions = {}, deadlineMs = 300000, copies = false, onGarden = null, inspect = null, sessions = undefined, keepLate = false } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-demo-")));
  const api = await backend(), repo = root ?? join(base, app.name), until = Date.now() + deadlineMs;
  let dev = null, garden = null;
  try {
    for (const [file, text] of Object.entries(root ? {} : app.files)) {
      await mkdir(dirname(join(repo, file)), { recursive: true });
      await writeFile(join(repo, file), text.replaceAll("{{API}}", api.url));
    }
    if (!root) await symlink(modules, join(repo, "node_modules"));
    dev = serve ? await serve({ repo, api, base }) : await viteFor(app, { repo, modules, root, api, base });
    if (sessions !== null) process.env.VIBEGARDEN_SESSIONS = sessions ?? join(base, "sessions");
    const out = join(base, "out");
    // A fresh output folder, and no memory of last time's way (E7): what
    // gets in is found as on a first run, never steered by an earlier one
    garden = createGarden({ repo, out, appUrl: dev.url, history: false, ...gardenOptions, lastWays: NO_LAST_WAYS });
    onGarden?.(garden);
    await garden.start();
    let late = !await settled(garden, until);
    if (late && !keepLate) throw new Error("the garden never settled");
    const wrong = [], opened = {}, demo = {}, ways = {};
    const roles = garden.graph.roles.filter((r) => r.kind === "account").map((r) => r.name);
    for (const role of roles) {
      demo[role] = garden.graph.roles.find((r) => r.name === role).demo ?? null;
      if (demo[role]?.state === "ready") await garden.useDemo(role, true);
    }
    // One whose server keeps it out gets its private copy, once its state
    // is known (a demo login may still be making up its mind)
    for (let round = 0, asked = new Set(); copies && !late && round < 3; round++) {
      const now = roles.filter((r) => !asked.has(r) && garden.graph.roles.find((x) => x.name === r)?.demo?.state === "copy");
      if (!now.length) { if (roles.some((r) => ["trying", "making"].includes(garden.graph.roles.find((x) => x.name === r)?.demo?.state))) { late = !await settled(garden, until); continue; } break; }
      for (const role of now) { asked.add(role); await garden.useDemo(role, true); }
      late = !await settled(garden, until);
      for (const role of roles) demo[role] = garden.graph.roles.find((r) => r.name === role).demo ?? null;
    }
    for (const role of roles) opened[role] = garden.graph.nodes.filter((n) => n.type === "page" && n.role === role && n.status === "observed").map((n) => n.path);
    // A spinner, or an error because no backend answers, is no page got into
    for (const p of (await readPictures(out)).values()) if (p.role === "guest" && p.waiting) opened.guest = opened.guest?.filter((x) => x !== p.path);
    for (const p of (await readPictures(out)).values()) if (p.status === "sketch" && p.way) (ways[p.role] ??= new Set()).add(p.way);
    for (const path of app.admin ?? []) if (opened.guest?.includes(path)) wrong.push(`a visitor got into ${path}`);
    const members = app.members ?? ["member"];
    for (const name of [...members, "admin"]) {
      // Whoever runs things may go by the app's own name for them
      const role = roles.includes(name) || members.includes(name) ? name : roles.find((r) => !["guest", ...members].includes(r)) ?? name;
      if (!roles.includes(role)) { if (members.includes(name) || app.kept?.length) wrong.push(`no ${role} on the tree`); continue; }
      if (demo[role]?.state !== "ready") { wrong.push(`${role}: ${demo[role]?.state ?? "no demo login"}`); continue; }
      // A page in an area named for an account (/admin) is on its tree alone
      for (const path of members.includes(name) ? app.member ?? [] : app.admin ?? []) if (garden.graph.nodes.some((n) => n.role === role && n.path === path) && !opened[role].includes(path)) wrong.push(`${role} isn't in ${path}: ${garden.graph.nodes.find((n) => n.role === role && n.path === path)?.reason ?? "not tried"}`);
    }
    for (const path of app.kept ?? []) for (const name of members) if (opened[name]?.includes(path)) wrong.push(`a ${name} got into ${path}`);
    for (const h of api.heard) if (h.demo || !["GET", "HEAD", "OPTIONS"].includes(h.method)) wrong.push(`the backend was sent ${h.method} ${h.url}${h.demo ? " with the demo login" : ""}`);
    log(garden.log);
    const more = inspect ? await inspect({ garden, out, api, url: dev.url, repo, late }) : null;
    return { opened, demo, ways: Object.fromEntries(Object.entries(ways).map(([k, v]) => [k, [...v]])), wrong: [...new Set(wrong)], late, more };
  } finally {
    await garden?.close();
    await dev?.close();
    api.close();
    await rm(base, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

// ---- The app's own dev server, for the corpus ----

// What serves the app: { bin, args, host, env }, or null when its package
// has no dev script. A server that draws its pages is started as a private
// copy of the app is (serverOf); plain Vite and Create React App by their
// own command; anything else by its dev script, told the port
export function devCommand(pkg, port) {
  const serve = serverOf(pkg);
  if (serve) return { bin: serve.bin, args: serve.args(port), host: serve.host, env: {} };
  const dev = pkg?.scripts?.dev ?? "";
  if (/(?:^|&&\s*|;\s*)vite(?:\s+(?:dev|serve))?(?:\s+-[^&;|]*)?\s*$/.test(dev)) return { bin: "vite", args: ["--host", "127.0.0.1", "--port", String(port), "--strictPort"], host: "127.0.0.1", env: {} };
  if (/react-scripts\s+start/.test(dev) || (!dev && /react-scripts\s+start/.test(pkg?.scripts?.start ?? ""))) return { bin: "react-scripts", args: ["start"], host: "127.0.0.1", env: { HOST: "127.0.0.1", BROWSER: "none" } };
  if (dev) return { bin: null, args: ["run", "dev", "--", "--port", String(port)], host: "localhost", env: {} };
  return null;
}

// What the app is started with: only what a program needs to run, a HOME of
// its own, and a made-up value for every setting it names (src/demo/copy.mjs
// madeUp): a Supabase address is the stand-in's, a database's an address
// nothing listens at, a secret ours. No value from a .env file is kept
export async function madeUpEnv({ scan, answers, url, home }) {
  const { names } = await settingsOf(scan.ctx, scan.sources), env = {}, at = { answers, url };
  for (const name of names) env[name] = /CLERK_PUBLISHABLE_KEY$/.test(name) ? CLERK_KEY : madeUp(name, at);
  Object.assign(env, { AUTH_SECRET: DEMO_SECRET, NEXTAUTH_SECRET: DEMO_SECRET, BETTER_AUTH_SECRET: DEMO_SECRET, NEXTAUTH_URL: url, AUTH_URL: url, BETTER_AUTH_URL: url, AUTH_TRUST_HOST: "true", SKIP_ENV_VALIDATION: "1" });
  for (const [name, value] of Object.entries({ DATABASE_URL: madeUp("DATABASE_URL", at), PGHOST: "127.0.0.1", PGPORT: "9", MYSQL_HOST: "127.0.0.1", MYSQL_TCP_PORT: "9", REDIS_URL: madeUp("REDIS_URL", at), MONGODB_URI: madeUp("MONGODB_URI", at) })) env[name] ??= value;
  const needed = Object.fromEntries(["PATH", "LANG", "LC_ALL", "TMPDIR", "SHELL"].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  return { ...needed, ...env, HOME: home, USERPROFILE: home, NODE_ENV: "development", BROWSER: "none", CI: "1", NEXT_TELEMETRY_DISABLED: "1", ASTRO_TELEMETRY_DISABLED: "1", NUXT_TELEMETRY_DISABLED: "1", STORYBOOK_DISABLE_TELEMETRY: "1", COREPACK_DEFAULT_TO_LATEST: "0", COREPACK_ENABLE_DOWNLOAD_PROMPT: "0" };
}

export const START_MS = 120000;
// Why a server that stopped or never answered didn't start, in one line
export const startLine = (text) => {
  const lines = String(text ?? "").split("\n").map((l) => l.replace(/\x1b\[[0-9;]*m/g, "").trim()).filter(Boolean);
  const said = (re) => lines.find((l) => re.test(l) && !/^at /.test(l) && !/\b0 errors?\b/i.test(l));
  return (said(/^\w*Error\b|\bError:/) ?? said(/error|cannot|can't|not found|missing|invalid|failed/i) ?? lines.at(-1) ?? "").slice(0, 200);
};

// A serve for tryApp: the app's own dev server. scan: the app as tier 0 read
// it. answers: where a Supabase address points (the backend that knows
// nobody, unless given). Throws "didn't start: <first line>"
export function devServer({ dir, workspace = dir, scan, answers = null, startMs = START_MS }) {
  return async ({ api, base }) => {
    const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
    const port = await freePort(), how = devCommand(pkg, port);
    if (!how) throw new Error("didn't start: it has no dev script");
    const url = `http://${how.host}:${port}`, home = join(base, "home");
    await mkdir(home, { recursive: true });
    const env = { ...await madeUpEnv({ scan, answers: answers ?? api.url, url, home }), ...how.env, PORT: String(port) };
    const bin = how.bin ? [join(dir, "node_modules", ".bin", how.bin), join(workspace, "node_modules", ".bin", how.bin)].find(existsSync) : "npm";
    if (!bin) throw new Error(`didn't start: no ${how.bin} in its packages`);
    const server = keptProcess(bin, how.args, { cwd: dir, env, heard: true });
    let said = "";
    for (const s of [server.child.stdout, server.child.stderr]) s?.on("data", (c) => { said = (said + c).slice(-40000); });
    const close = async () => { server.end(); await Promise.race([server.exited, delay(3000)]); };
    for (const end = Date.now() + startMs; ;) {
      const stopped = await Promise.race([server.exited, delay(500, null)]);
      if (stopped) throw new Error(`didn't start: ${startLine(said) || `exited with ${stopped.code}`}`);
      const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(30000) }).catch(() => null);
      if (response) { await response.body?.cancel().catch(() => {}); return { url, close, said: () => said }; }
      if (Date.now() > end) { await close(); throw new Error(`didn't start: no answer within ${Math.round(startMs / 1000)} s${startLine(said) ? `: ${startLine(said)}` : ""}`); }
    }
  };
}
