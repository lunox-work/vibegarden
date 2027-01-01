// node test/next-ahead.mjs [14|15|15t|16 …]: /vibegarden answered ahead of a
// Next.js app's middleware (src/host/ahead.mjs), on a small real Next app
// set up by `vibegarden init` whose middleware sends everything to /login.
// For each Next version: the garden's page, its status, the bubble, its
// event stream and a file it doesn't have answer from the garden, with no
// route in the app; the app's pages carry the bubble, with the nonce of a
// strict policy, and one that streams is not held back; another
// Host is refused; the app's own pages still go through its middleware; and
// Next's HMR websocket still upgrades. 15t is Next 15 with --turbopack (16
// has it by default), and with none named all four run.
//
// Not in npm test: Next.js comes from the registry, once, into
// out/demo/next-packages/<major> (no install scripts), or from
// VIBEGARDEN_NEXT_PACKAGES, a folder with a folder of each major.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, F1
import { spawnSync } from "node:child_process";
import { connect } from "node:net";
import { access, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { init } from "../src/init.mjs";
import { keptProcess } from "../src/kept-process.mjs";
import { freePort } from "../src/util.mjs";
import { insideEnv, placeCheckout } from "./corpus/inside.mjs";

const REACT = { 14: "18", 15: "19", 16: "19" };
const there = (path) => access(path).then(() => true, () => false);

async function packages(major) {
  const dir = resolve(process.env.VIBEGARDEN_NEXT_PACKAGES ?? fileURLToPath(new URL("../out/demo/next-packages", import.meta.url)), String(major));
  if (!await there(join(dir, "node_modules/next"))) {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "package.json"), JSON.stringify({ name: `next-${major}`, private: true }));
    console.log(`Installing Next.js ${major} (once)…`);
    const out = spawnSync("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", `next@${major}`, `react@${REACT[major]}`, `react-dom@${REACT[major]}`], { cwd: dir, stdio: "inherit" });
    if (out.status !== 0) throw new Error(`npm install exited with ${out.status}`);
  }
  return realpath(join(dir, "node_modules"));
}

// Everything, the garden's address included, sent to /login: what the
// apps that didn't start did. Next 16 calls it proxy
const GUARD = `import { NextResponse } from "next/server";
export function NAME(request) {
  const { pathname } = request.nextUrl;
  if (pathname === "/login") return NextResponse.next();
  if (pathname === "/slow") return NextResponse.next({ headers: { "content-security-policy": "script-src 'self' 'nonce-abc123' 'unsafe-eval'" } });
  return NextResponse.redirect(new URL("/login?from=" + encodeURIComponent(pathname), request.url));
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
`;
// root: the packages' folder, which Turbopack is told is the app's root
const appFiles = (major, root, turbopack) => ({
  "package.json": JSON.stringify({ name: "ahead", private: true, scripts: { dev: "next dev" }, dependencies: { next: String(major), react: REACT[major], "react-dom": REACT[major] } }),
  "next.config.mjs": `const nextConfig = ${major >= 16 ? JSON.stringify({ turbopack: { root } }) : turbopack ? JSON.stringify({ experimental: { turbo: { root } } }) : "{}"};\n\nexport default nextConfig;\n`,
  "app/layout.js": "export default function Layout({ children }) {\n  return (\n    <html>\n      <body>{children}</body>\n    </html>\n  );\n}\n",
  "app/page.js": "export default function Home() { return <main><h1>Home</h1></main>; }\n",
  "app/login/page.js": "export default function Login() { return <main><h1>Log in</h1></main>; }\n",
  "app/slow/page.js": 'import { Suspense } from "react";\nexport const dynamic = "force-dynamic";\nasync function Late() { await new Promise((done) => setTimeout(done, 1500)); return <p>late</p>; }\nexport default function Slow() { return <main><h1>Slow</h1><Suspense fallback={<p>wait</p>}><Late /></Suspense></main>; }\n',
  [major >= 16 ? "proxy.js" : "middleware.js"]: GUARD.replace("NAME", major >= 16 ? "proxy" : "middleware"),
});

const get = (url, headers = {}) => new Promise((done, fail) => {
  const req = request(url, { headers }, (res) => {
    let body = "", first = null;
    res.setEncoding("utf8");
    res.once("data", () => { first = Date.now(); });
    // An event stream never ends: its first words are enough
    res.on("data", (c) => { body += c; if (/event-stream/.test(res.headers["content-type"] ?? "") && body.includes("retry:")) { res.destroy(); done({ status: res.statusCode, headers: res.headers, body }); } });
    res.on("end", () => done({ status: res.statusCode, headers: res.headers, body, first }));
  });
  req.on("error", fail);
  req.setTimeout(120000, () => req.destroy(new Error("no answer in 120 s")));
  req.end();
});

// The first line of the answer to a websocket upgrade
const upgrade = (port, path) => new Promise((done) => {
  const socket = connect(port, "127.0.0.1", () => socket.write(`GET ${path} HTTP/1.1\r\nHost: localhost:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`));
  let said = "";
  socket.on("data", (c) => { said += c; if (said.includes("\r\n")) { socket.destroy(); done(said.split("\r\n")[0]); } });
  socket.on("error", () => done("error"));
  setTimeout(() => { socket.destroy(); done(said.split("\r\n")[0] || "no answer"); }, 60000);
});

async function tryNext(major, turbopack = false) {
  // The app inside the packages' folder, which Next and React are found
  // from: Turbopack compiles nothing outside the folder of its lockfile
  const modules = await packages(major), base = await realpath(await mkdtemp(join(dirname(modules), "ahead-"))), app = join(base, "app"), wrong = [];
  let server = null;
  try {
    for (const [file, text] of Object.entries(appFiles(major, dirname(modules), turbopack))) { await mkdir(dirname(join(app, file)), { recursive: true }); await writeFile(join(app, file), text); }
    // This checkout copied in as vibegarden, as the corpus puts it
    await placeCheckout(join(app, "node_modules", "vibegarden"));
    const { changed } = await init(["--no-open"], { cwd: app, say: () => {}, run: async () => ({ code: 1 }), browser: async () => {}, sql: async () => {}, open: async () => false, running: async () => null, serves: async () => false });
    if (!changed.some((f) => f.endsWith("next.config.mjs"))) wrong.push(`init didn't set up next.config: ${changed.join(", ")}`);
    if (changed.some((f) => /\/app\/(?:vibegarden|layout)/.test(f.slice(base.length + 4)))) wrong.push(`init changed more than the config: ${changed.join(", ")}`);
    const port = await freePort(), home = join(base, "home");
    await mkdir(home);
    const env = { PATH: process.env.PATH, HOME: home, TMPDIR: process.env.TMPDIR ?? tmpdir(), NEXT_TELEMETRY_DISABLED: "1", ...insideEnv(), VIBEGARDEN_PICTURE_LIMIT: "1" };
    server = keptProcess(join(modules, ".bin", "next"), ["dev", ...(turbopack ? ["--turbopack"] : []), "-p", String(port), "-H", "127.0.0.1"], { cwd: app, env, heard: true });
    let said = "";
    for (const s of [server.child.stdout, server.child.stderr]) s?.on("data", (c) => { said = (said + c).slice(0, 20000); });
    const url = `http://127.0.0.1:${port}`;
    for (const end = Date.now() + 120000; ;) {
      if (await get(`${url}/login`).then(() => true, () => false)) break;
      if (Date.now() > end) throw new Error(`Next ${major} didn't start: ${said.slice(-500)}`);
      await delay(500);
    }
    const page = await get(`${url}/vibegarden/`);
    if (page.status !== 200 || !page.body.includes("const LIVE =")) wrong.push(`the garden's page: HTTP ${page.status} ${page.headers.location ?? ""}`);
    const status = await get(`${url}/vibegarden/status.json`);
    if (status.status !== 200 || !/"garden"/.test(status.body)) wrong.push(`status.json: HTTP ${status.status}`);
    const bubble = await get(`${url}/vibegarden/bubble.js`);
    if (bubble.status !== 200 || !/javascript/.test(bubble.headers["content-type"] ?? "")) wrong.push(`bubble.js: HTTP ${bubble.status}`);
    const events = await get(`${url}/vibegarden/events`);
    if (events.status !== 200 || !events.body.includes("retry:")) wrong.push(`events: HTTP ${events.status}`);
    const missing = await get(`${url}/vibegarden/nothing-here`);
    if (missing.status !== 404) wrong.push(`a file the garden doesn't have: HTTP ${missing.status}`);
    const elsewhere = await get(`${url}/vibegarden/`, { host: "example.com" });
    if (elsewhere.status !== 403) wrong.push(`another Host: HTTP ${elsewhere.status}`);
    const html = { accept: "text/html", "accept-encoding": "gzip" }, login = await get(`${url}/login`, html);
    if (login.status !== 200 || login.body.split('<script src="/vibegarden/bubble.js"').length !== 2) wrong.push(`the bubble on a page: HTTP ${login.status}, ${login.body.split("/vibegarden/bubble.js").length - 1} lines`);
    await get(`${url}/slow`, html);
    const from = Date.now(), slow = await get(`${url}/slow`, html);
    if (!slow.body.includes('<script nonce="abc123" src="/vibegarden/bubble.js"')) wrong.push("the bubble on a page with a strict policy");
    if (!slow.body.includes("late") || slow.first - from > 1000) wrong.push(`a page that streams was held: its first piece after ${slow.first - from} ms`);
    const home_ = await get(`${url}/`);
    if (home_.status < 300 || home_.status >= 400 || !/\/login/.test(home_.headers.location ?? "")) wrong.push(`the app's own page didn't go through its middleware: HTTP ${home_.status}`);
    // Next 16 moved it to /_next/hmr
    const hmr = await upgrade(port, major >= 16 ? "/_next/hmr" : "/_next/webpack-hmr");
    if (!/ 101 /.test(hmr)) wrong.push(`HMR's websocket: ${hmr}`);
    return { wrong, said };
  } finally {
    server?.end();
    await Promise.race([server?.exited, delay(5000)]);
    await rm(base, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }
}

const asked = process.argv.slice(2).filter((a) => /^(?:14|15t?|16)$/.test(a));
let failed = 0;
for (const name of asked.length ? asked : ["14", "15", "15t", "16"]) {
  const t = Date.now(), major = Number.parseInt(name, 10), turbopack = name.endsWith("t");
  const { wrong, said } = await tryNext(major, turbopack).catch((error) => ({ wrong: [error.message] }));
  console.log(`${wrong.length ? "✗" : "✓"} Next.js ${major}${turbopack ? " with Turbopack" : ""} (${Math.round((Date.now() - t) / 1000)} s)${wrong.map((w) => `\n    ${w}`).join("")}`);
  if (wrong.length && said && process.env.VIBEGARDEN_SAY) console.log(said.slice(0, 4000));
  failed += wrong.length ? 1 : 0;
}
process.exit(failed ? 1 : 0);
