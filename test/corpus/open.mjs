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
import { delimiter, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { demoToken } from "../../src/demo/account.mjs";
import { CLERK_KEY, DEMO_SECRET, devCommand, madeUp, settingsOf, warmUp } from "../../src/demo/copy.mjs";
import { createGarden } from "../../src/garden.mjs";
import { NO_LAST_WAYS } from "../../src/signin-ways.mjs";
import { keptProcess } from "../../src/kept-process.mjs";
import { pageIn, pagesOf } from "../../src/pages.mjs";
import { readPictures } from "../../src/pictures.mjs";
import { freePort } from "../../src/util.mjs";
import { pageHref } from "../../src/app-base.mjs";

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
  const api = await backend(), repo = root ?? join(base, app.name);
  let dev = null, garden = null, until = Infinity;
  try {
    for (const [file, text] of Object.entries(root ? {} : app.files)) {
      await mkdir(dirname(join(repo, file)), { recursive: true });
      await writeFile(join(repo, file), text.replaceAll("{{API}}", api.url));
    }
    if (!root) await symlink(modules, join(repo, "node_modules"));
    dev = serve ? await serve({ repo, api, base }) : await viteFor(app, { repo, modules, root, api, base });
    // The clock starts once the app answers (a Next.js app warmed first)
    until = Date.now() + deadlineMs;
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
    // A demo login still being tried, or its copy made, is waited for to the
    // deadline: the garden is quiet meanwhile, so settled alone ends at once
    const making = () => roles.some((r) => ["trying", "making"].includes(garden.graph.roles.find((x) => x.name === r)?.demo?.state));
    while (!late && making()) late = !await settled(garden, until);
    for (const role of roles) {
      demo[role] = garden.graph.roles.find((r) => r.name === role).demo ?? null;
      if (demo[role]?.state === "ready") await garden.useDemo(role, true);
    }
    // One whose server keeps it out gets its private copy, once its state
    // is known (a demo login may still be making up its mind)
    for (let round = 0, asked = new Set(); copies && !late && round < 3; round++) {
      const now = roles.filter((r) => !asked.has(r) && garden.graph.roles.find((x) => x.name === r)?.demo?.state === "copy");
      if (!now.length) { if (making()) { while (!late && making()) late = !await settled(garden, until); continue; } break; }
      for (const role of now) { asked.add(role); await garden.useDemo(role, true); }
      late = !await settled(garden, until);
      for (const role of roles) demo[role] = garden.graph.roles.find((r) => r.name === role).demo ?? null;
    }
    for (const role of roles) opened[role] = pagesOf(garden.graph, role).filter((n) => n.status === "observed").map((n) => n.path);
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
      for (const path of members.includes(name) ? app.member ?? [] : app.admin ?? []) if (pageIn(garden.graph, role, path) && !opened[role].includes(path)) wrong.push(`${role} isn't in ${path}: ${pageIn(garden.graph, role, path)?.reason ?? "not tried"}`);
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

// What serves the app (src/demo/copy.mjs, where a copy of it is started too)
export { devCommand };
// Whether the dev script, or one of the dev:… scripts it runs, runs a .ts
// file with plain node, which a Node older than 22.18 can't
export const runsTs = (pkg) => Object.entries(pkg?.scripts ?? {}).some(([name, script]) => (name === "dev" || name.startsWith("dev:")) && /(?:^|[\s;&|])node\s+(?:-\S+\s+)*[^\s;&|-][^\s;&|]*\.[cm]?ts(?:\s|$|[;&|])/.test(script));
// The addresses a dev server says it serves at, on this machine: those on a
// "Local:" line first (Vite's, Next's), where a script starts more than one.
// others: false for those alone
const LOCAL_ADDRESS = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+/g;
export const announced = (text, { others = true } = {}) => {
  const lines = String(text ?? "").replace(/\x1b\[[0-9;]*m/g, "").split("\n"), local = (l) => /\bLocal:/i.test(l);
  return [...new Set([...lines.filter(local), ...(others ? lines.filter((l) => !local(l)) : [])].flatMap((l) => [...l.matchAll(LOCAL_ADDRESS)].map((m) => m[0])))];
};
// How long a script's other servers are waited past for one on a "Local:" line
const OTHERS_MS = 30000;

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
// nobody, unless given). manager: [command, first args] that runs its dev
// script (fetch.mjs managerCommand). tsx: tsx's loader, given to a dev
// script that runs a .ts file with plain node. env: more settings. Its own
// address is PORT, and the tool's own
// option only where the script runs it itself (devCommand); where the
// dev script names its own port, the address it says it serves at is used.
// A Next.js app's home page, then each page with an address of its own
// that scan read (12 at most), is asked for once (warmUp) before it is
// given back, so the deadline isn't spent on Next compiling them. Gives
// { url, close, said, ms, warm: { ms, pages }, stopped }, stopped() saying
// why, once the server stopped by itself. Throws "didn't start: <first line>"
const WARM = { pages: 12, ms: 240000 };
// script: a dev script to run in place of the app's own (the corpus's,
// without the part that starts a database: database.mjs), by the shell,
// with the packages' commands on PATH as a manager's run puts them
export function devServer({ dir, workspace = dir, scan, answers = null, startMs = START_MS, manager = ["npm", []], tsx = null, env: more = {}, script = null }) {
  return async ({ api, base }) => {
    const t = Date.now(), own = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
    const pkg = script ? { ...own, scripts: { ...own.scripts, dev: script } } : own;
    const port = await freePort(), how = devCommand(pkg, port);
    if (!how) throw new Error("didn't start: it has no dev script");
    let url = `http://${how.host}:${port}`;
    const home = join(base, "home");
    await mkdir(home, { recursive: true });
    const env = { ...await madeUpEnv({ scan, answers: answers ?? api.url, url, home }), ...how.env, PORT: String(port), ...more };
    if (tsx && runsTs(pkg)) env.NODE_OPTIONS = [env.NODE_OPTIONS, `--import=${tsx}`].filter(Boolean).join(" ");
    if (script && !how.bin) env.PATH = [...new Set([join(dir, "node_modules", ".bin"), join(workspace, "node_modules", ".bin")])].concat(env.PATH ?? []).join(delimiter);
    const bin = how.bin ? [join(dir, "node_modules", ".bin", how.bin), join(workspace, "node_modules", ".bin", how.bin)].find(existsSync) : script ? "/bin/sh" : manager[0];
    if (!bin) throw new Error(`didn't start: no ${how.bin} in its packages`);
    const args = how.bin ? how.args : script ? ["-c", script] : [...manager[1], "run", "dev"];
    const server = keptProcess(bin, args, { cwd: dir, env, heard: true });
    let said = "";
    for (const s of [server.child.stdout, server.child.stderr]) s?.on("data", (c) => { said = (said + c).slice(-40000); });
    let closing = false, ended = null;
    server.exited.then((how) => { if (!closing) ended = how ?? {}; });
    const close = async () => { closing = true; server.end(); await Promise.race([server.exited, delay(3000)]); };
    const stoppedBy = () => (ended ? startLine(said) || `exited with ${ended.code}` : null);
    const serves = async (at) => { const response = await fetch(at, { redirect: "manual", signal: AbortSignal.timeout(30000) }).catch(() => null); await response?.body?.cancel().catch(() => {}); return !!response; };
    for (const end = Date.now() + startMs; ;) {
      const stopped = await Promise.race([server.exited, delay(500, null)]);
      if (stopped) throw new Error(`didn't start: ${startLine(said) || `exited with ${stopped.code}`}`);
      let up = await serves(url);
      // A script that runs something else may serve where it says, not at
      // PORT: on a "Local:" line, else, after a while, anywhere it says
      if (!up && !how.bin) for (const at of announced(said, { others: Date.now() - t > OTHERS_MS })) if (await serves(at)) { url = at; up = true; break; }
      if (up) {
        const ms = Date.now() - t, next = how.bin === "next" || (!how.bin && !!(pkg.dependencies?.next ?? pkg.devDependencies?.next));
        let warm = null;
        if (next) {
          const w = Date.now(), paths = ["/", ...new Set((scan?.routes ?? []).map((r) => r.path).filter((p) => typeof p === "string" && p !== "/" && !/[:[*]/.test(p)))].slice(0, WARM.pages + 1);
          for (const path of paths) if (Date.now() - w < WARM.ms) await warmUp(pageHref(path, url, scan?.base), { ms: Math.min(60000, WARM.ms - (Date.now() - w)) });
          warm = { ms: Date.now() - w, pages: paths.length };
        }
        return { url, close, said: () => said, ms, warm, stopped: stoppedBy };
      }
      if (Date.now() > end) { await close(); throw new Error(`didn't start: no answer within ${Math.round(startMs / 1000)} s${startLine(said) ? `: ${startLine(said)}` : ""}`); }
    }
  };
}
