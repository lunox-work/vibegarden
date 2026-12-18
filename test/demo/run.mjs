// npm run test:demo [-- app…]: a demo login (src/demo/) on each app in
// apps.mjs, or on the ones named, through the real garden: the app served
// by its own Vite with its own libraries, against a backend that knows
// nobody. Each must be kept shut to a visitor, offer a demo login once one
// works, open what that user may open, keep a member out of the admin's
// page, and send the backend nothing: no write, and never the made-up
// account's token.
//
// Not in npm test: the libraries come from the registry, once, into
// out/demo/packages (no install scripts), or from
// VIBEGARDEN_DEMO_PACKAGES, a folder that has them already.
// Spec: docs/specs/2026-12-17-demo-login-design.md
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { access, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { demoToken } from "../../src/demo/account.mjs";
import { createGarden } from "../../src/garden.mjs";
import { readPictures } from "../../src/pictures.mjs";
import { APPS } from "./apps.mjs";
import { oldShape } from "../fixtures/old-shape.mjs";

const PACKAGES = ["@auth0/auth0-react@2", "@base44/sdk@0.8", "@clerk/clerk-react@5", "@supabase/supabase-js@2", "@tanstack/react-query@5", "@trpc/client@11", "@trpc/react-query@11", "@trpc/server@11", "@vitejs/plugin-react@4", "axios@1", "better-auth@1", "firebase@13", "js-cookie@3", "jwt-decode@4", "pinia@4", "pocketbase@0.29", "react@18", "react-dom@18", "react-router-dom@6", "superjson@2", "vite@6", "vue@3", "vue-router@4", "wouter@3", "zustand@5"];
const there = (path) => access(path).then(() => true, () => false);

async function packages() {
  const dir = resolve(process.env.VIBEGARDEN_DEMO_PACKAGES ?? fileURLToPath(new URL("../../out/demo/packages", import.meta.url)));
  if (!await there(join(dir, "node_modules/vite"))) {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "package.json"), JSON.stringify({ name: "demo-packages", private: true }));
    console.log("Installing the test apps' libraries (once)…");
    const out = spawnSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...PACKAGES], { cwd: dir, stdio: "inherit" });
    if (out.status !== 0) throw new Error(`npm install exited with ${out.status}`);
  }
  return realpath(join(dir, "node_modules"));
}

// The made-up token's last part, wherever it is sent
const MARK = demoToken({ role: "user" }, null).split(".").at(-1);
// Clerk's script for a visitor: nobody signed in
const CLERK = `window.Clerk = { version: "5.0.0", loaded: false, status: "loading", client: { sessions: [] }, session: null, user: null, organization: null, async load() { this.loaded = true; this.status = "ready"; for (const f of this.heard) f(this); }, heard: new Set(), addListener(f) { this.heard.add(f); f(this); return () => this.heard.delete(f); }, on(e, f, o) { if (o?.notify || this.loaded) f(this.status); }, off() {} };`;

// Knows nobody: what it is asked is kept, to check nothing of the demo
// login reached it. "/rest/v1/" answers as Supabase does to a visitor: no rows
async function backend() {
  const heard = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      heard.push({ method: req.method, url: req.url, demo: `${JSON.stringify(req.headers)}${body}${req.url}`.includes(MARK) || /00000000-0000-4000-8000/.test(body + req.url) });
      const cors = { "access-control-allow-origin": req.headers.origin ?? "*", "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*", "access-control-allow-methods": "*", "access-control-allow-credentials": "true", "content-type": "application/json" };
      if (req.method === "OPTIONS") { res.writeHead(204, cors); res.end(); return; }
      if (req.url.startsWith("/npm/@clerk/clerk-js")) { res.writeHead(200, { ...cors, "content-type": "text/javascript" }); res.end(CLERK); return; }
      const rows = req.url.startsWith("/rest/v1/");
      res.writeHead(rows ? 200 : 401, cors);
      res.end(rows ? "[]" : '{"message":"Unauthorized"}');
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}`, heard, close: () => server.close() };
}

// One app through the garden. root: an app already on disk with its own
// packages, in place of app.files. Returns { opened, demo, ways, wrong }
export async function tryApp(app, { modules, root = null, log = () => {} } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-demo-")));
  const api = await backend(), repo = root ?? join(base, app.name);
  let dev = null, garden = null;
  try {
    for (const [file, text] of Object.entries(root ? {} : app.files)) {
      await mkdir(dirname(join(repo, file)), { recursive: true });
      await writeFile(join(repo, file), text.replaceAll("{{API}}", api.url));
    }
    if (!root) await symlink(modules, join(repo, "node_modules"));
    const vite = await import(pathToFileURL(join(modules, "vite/dist/node/index.js")));
    const react = (await import(pathToFileURL(join(modules, "@vitejs/plugin-react/dist/index.js")))).default;
    const vue = /"vue"/.test(await readFile(join(repo, "package.json"), "utf8"));
    // A repository whose own settings say where its pages are (client/)
    const own = root ? (await vite.loadConfigFromFile({ command: "serve", mode: "development" }, undefined, repo))?.config : null;
    dev = await vite.createServer({ root: own?.root ? resolve(repo, own.root) : repo, logLevel: "silent", configFile: root ? ["js", "ts", "mjs"].map((e) => join(repo, `vite.config.${e}`)).find(existsSync) : false, cacheDir: join(base, ".vite"), plugins: root || vue ? [] : [react()], server: { port: 0, host: "127.0.0.1", ...(root ? {} : { proxy: { "/api": api.url } }), fs: { strict: false } } });
    await dev.listen();
    process.env.VIBEGARDEN_SESSIONS = join(base, "sessions");
    const out = join(base, "out");
    garden = createGarden({ repo, out, appUrl: dev.resolvedUrls.local[0], history: false });
    await garden.start();
    for (let quiet = 0, t = Date.now(); quiet < 8;) {
      await new Promise((done) => setTimeout(done, 400));
      quiet = garden.picturing || !garden.leafed ? 0 : quiet + 1;
      if (Date.now() - t > 300000) throw new Error("the garden never settled");
    }
    const wrong = [], opened = {}, demo = {}, ways = {};
    const roles = garden.graph.roles.filter((r) => r.kind === "account").map((r) => r.name);
    for (const role of roles) {
      demo[role] = garden.graph.roles.find((r) => r.name === role).demo ?? null;
      if (demo[role]?.state === "ready") await garden.useDemo(role, true);
    }
    for (const role of roles) opened[role] = oldShape(garden.graph).nodes.filter((n) => n.type === "page" && n.role === role && n.status === "observed").map((n) => n.path);
    // A spinner, or an error because no backend answers, is no page got into
    for (const p of (await readPictures(out)).values()) if (p.role === "guest" && p.waiting) opened.guest = opened.guest?.filter((x) => x !== p.path);
    for (const p of (await readPictures(out)).values()) if (p.status === "sketch" && p.way) (ways[p.role] ??= new Set()).add(p.way);
    for (const path of app.admin) if (opened.guest?.includes(path)) wrong.push(`a visitor got into ${path}`);
    const members = app.members ?? ["member"];
    for (const name of [...members, "admin"]) {
      // Whoever runs things may go by the app's own name for them
      const role = roles.includes(name) || members.includes(name) ? name : roles.find((r) => !["guest", ...members].includes(r)) ?? name;
      if (!roles.includes(role)) { if (members.includes(name) || app.kept.length) wrong.push(`no ${role} on the tree`); continue; }
      if (demo[role]?.state !== "ready") { wrong.push(`${role}: ${demo[role]?.state ?? "no demo login"}`); continue; }
      // A page in an area named for an account (/admin) is on its tree alone
      for (const path of members.includes(name) ? app.member : app.admin) if (oldShape(garden.graph).nodes.some((n) => n.role === role && n.path === path) && !opened[role].includes(path)) wrong.push(`${role} isn't in ${path}: ${oldShape(garden.graph).nodes.find((n) => n.role === role && n.path === path)?.reason ?? "not tried"}`);
    }
    for (const path of app.kept) for (const name of members) if (opened[name]?.includes(path)) wrong.push(`a ${name} got into ${path}`);
    for (const h of api.heard) if (h.demo || !["GET", "HEAD", "OPTIONS"].includes(h.method)) wrong.push(`the backend was sent ${h.method} ${h.url}${h.demo ? " with the demo login" : ""}`);
    log(garden.log);
    return { opened, demo, ways: Object.fromEntries(Object.entries(ways).map(([k, v]) => [k, [...v]])), wrong: [...new Set(wrong)] };
  } finally {
    await garden?.close();
    await dev?.close();
    api.close();
    await rm(base, { recursive: true, force: true });
  }
}

if (process.argv[1] && await realpath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const named = process.argv.slice(2), modules = await packages();
  const apps = named.length ? APPS.filter((a) => named.includes(a.name)) : APPS;
  let failed = 0;
  for (const app of apps) {
    const t = Date.now(), got = await tryApp(app, { modules }).catch((error) => ({ wrong: [error.message], ways: {} }));
    if (got.wrong.length) failed++;
    console.log(`${got.wrong.length ? "✖" : "✔"} ${app.name} (${((Date.now() - t) / 1000).toFixed(0)} s; ${Object.entries(got.ways).map(([role, w]) => `${role} ${w.join("+")}`).join(", ") || "no way in"})`);
    for (const w of got.wrong) console.log(`    ${w}`);
  }
  console.log(`\n${apps.length - failed} of ${apps.length} apps as expected`);
  process.exit(failed ? 1 : 0);
}
