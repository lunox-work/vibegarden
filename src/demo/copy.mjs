// A demo login for an app whose own server checks who is signed in (Next.js
// middleware, a loader, a server component). What a server asks can't be
// answered in the browser, so once the person asks for a demo login the
// app's dev server is run a second time, for as long as its pages are
// pictured, from a copy of the code where everything it asks is made up:
//
// - no .env file and no database file is copied, and nothing from this
//   process's environment but what a program needs to run. A setting meant
//   for the app's own pages (NEXT_PUBLIC_…) keeps its value; every other
//   one the app names gets a made-up value of the right kind
// - its Supabase address is a server here that answers as src/demo/supabase.mjs
//   does. Where its data is Postgres or SQLite its database is one of the
//   copy's own, made from the code with the made-up people in it
//   (src/demo/database.mjs), reached through a stand-in for Neon's driver
//   where the app uses it (src/demo/neon.mjs); any other database's is an
//   address nothing listens at
// - its secrets are ours, every one the code signs or seals a session with
//   whatever its name (src/demo/sealed.mjs), so a session can be signed for
//   the made-up account that is good in the copy and nowhere else: Auth.js's
//   sealed token, iron-session's cookie, a token the app signs itself, and
//   Clerk's, checked with a key of the copy's own
// - a Better Auth server in another repository is answered by the copy
//   itself, at the address the app's settings give it (src/demo/better-auth.mjs)
//
// So it reads none of the person's data, saves nothing, and the app they
// have running is never touched.
// Spec: docs/specs/2026-12-17-demo-login-design.md
import { createCipheriv, createHmac, createPublicKey, createSign, generateKeyPairSync, hkdfSync } from "node:crypto";
import { createServer } from "node:http";
import { constants } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { keptProcess } from "../kept-process.mjs";
import { placeAll } from "../place-packages.mjs";
import { alive, firstLine, freePort, nextLikeSixteen } from "../util.mjs";
import { DEMO_EMAIL, DEMO_ID, DEMO_NAME, demoWho } from "./account.mjs";
import { databaseOf, databaseWords, makeDatabase } from "./database.mjs";
import { ironSeal, leanPayload, readSealed, sessionPayload } from "./sealed.mjs";
import { answerSupabase, isSupabase, sessionCookies } from "./supabase.mjs";
import { betterAuthAnswer, betterAuthElsewhere, sessionToken } from "./better-auth.mjs";

const OPEN_MS = 90000;
export const DEMO_SECRET = "vibegarden-demo-secret-0123456789abcdef";
// Nothing listens at port 9: a database or a service a copy must not reach
const NOWHERE = "127.0.0.1:9";
const IS_PUBLIC = /^(?:VITE|NEXT_PUBLIC|REACT_APP|PUBLIC|NUXT_PUBLIC)_/;

// The command that serves the app, when it is one whose server draws its
// pages: { framework, bin, args(port) }, or null
export function serverOf(pkg) {
  // A dev script that runs its parts (run-p dev:*, concurrently) has the
  // server in one of them
  const scripts = pkg?.scripts ?? {}, dev = [scripts.dev ?? "", ...Object.entries(scripts).filter(([name]) => /^dev[:_-]/.test(name)).map(([, s]) => s)].join(" && "), deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const at = (bin, first, flag = "--host", host = "127.0.0.1") => ({ framework: bin, bin, host, args: (port) => [...first, flag, host, "--port", String(port)] });
  // Next asks itself at localhost for what a middleware lets through
  if (/(?:^|\s)next\s+dev\b/.test(dev)) return at("next", ["dev"], "--hostname", "localhost");
  if (/(?:^|\s)react-router\s+dev\b/.test(dev)) return at("react-router", ["dev"]);
  if (/(?:^|\s)remix\s+vite:dev\b/.test(dev)) return at("remix", ["vite:dev"]);
  if (/(?:^|\s)nuxi?\s+dev\b/.test(dev)) return at("nuxt", ["dev"]);
  if (/(?:^|\s)astro\s+dev\b/.test(dev)) return at("astro", ["dev"]);
  if (/(?:^|\s)vite\b/.test(dev) && Object.keys(deps).some((d) => /^(?:@tanstack\/(?:react|solid)-start|@sveltejs\/kit|@solidjs\/start)$/.test(d))) return at("vite", ["dev"]);
  return null;
}

// What serves the app, by its dev script: { bin, args, host, env }, or null
// when its package has none. Whoever runs it also gives the port as PORT.
// The tool's own option for it is added only where the script runs that
// tool itself (serverOf, plain Vite, Create React App, which reads PORT):
// bin null runs the dev script as it is, with nothing added, since an
// option given to a script that runs something else (run-p, a server of
// its own) is refused or lost
export function devCommand(pkg, port) {
  const serve = serverOf(pkg);
  if (serve) return { bin: serve.bin, args: serve.args(port), host: serve.host, env: {} };
  const dev = pkg?.scripts?.dev ?? "";
  if (/(?:^|&&\s*|;\s*)vite(?:\s+(?:dev|serve))?(?:\s+-[^&;|]*)?\s*$/.test(dev)) return { bin: "vite", args: ["--host", "127.0.0.1", "--port", String(port), "--strictPort"], host: "127.0.0.1", env: {} };
  if (/react-scripts\s+start/.test(dev) || (!dev && /react-scripts\s+start/.test(pkg?.scripts?.start ?? ""))) return { bin: "react-scripts", args: ["start"], host: "127.0.0.1", env: { HOST: "127.0.0.1", BROWSER: "none" } };
  if (dev) return { bin: null, args: [], host: "localhost", env: {} };
  return null;
}

// Next.js compiles a page the first time it is asked for, which on a large
// app takes longer than a picture waits: its home page is asked for once,
// before anything is timed. Redirects are followed on the app's own address
// alone. { ms, status }; never throws
export async function warmUp(url, { ms = 120000, signal = null } = {}) {
  const t = Date.now(), origin = new URL(url).origin, stop = signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
  let at = url, status = null;
  for (let hop = 0; hop < 4; hop++) {
    const response = await fetch(at, { redirect: "manual", signal: stop }).catch(() => null);
    if (!response) break;
    status = response.status;
    await response.arrayBuffer().catch(() => {});
    const next = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (!next || new URL(next, at).origin !== origin) break;
    at = new URL(next, at).href;
  }
  return { ms: Date.now() - t, status };
}

// Whether a copy could let a demo login in: the app's server draws its
// pages, and what it asks about a sign-in is something a copy can answer.
// A session kept as a row is, where the copy can have the database it is in
// So is Better Auth with no database of the app's at all: its server is in
// another repository, which the copy answers for (src/demo/better-auth.mjs)
export function canCopy(pkg) {
  const deps = Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies });
  const rows = deps.some((d) => /^(?:pg|postgres|@prisma\/client|drizzle-orm|better-sqlite3|@libsql\/client|@neondatabase\/serverless)$/.test(d));
  const anyDatabase = rows || deps.some((d) => /^(?:mongodb|mongoose|mysql2?|@planetscale\/|kysely$|sqlite3?$|@vercel\/postgres|@upstash\/|@electric-sql\/|typeorm$|sequelize$|knex$|@mikro-orm\/)/.test(d));
  return !!serverOf(pkg) && deps.some((d) => /^(?:@supabase\/|@clerk\/|@auth\/|next-auth$|jose$|jsonwebtoken$|iron-session$)/.test(d) || (rows && /^(?:better-auth|lucia)$/.test(d)) || (!anyDatabase && d === "better-auth"));
}

// A made-up value for a setting the app's server reads, by its name: one a
// check of settings at start (t3-env, zod) takes for real. database: the
// copy's own, where it has one
export function madeUp(name, { answers, url, database = null }) {
  if (/SUPABASE\w*URL$/.test(name)) return answers;
  if (/^(?:NEXT)?AUTH_URL$|(?:^|_)(?:APP|SITE|BASE|PUBLIC)_URL$|BETTER_AUTH_URL/.test(name)) return url;
  if (/(?:DATABASE|POSTGRES|PG|NEON|DB|DIRECT)\w*_?(?:URL|URI)\w*$|^POSTGRES_PRISMA_URL$/.test(name)) return database ?? `postgresql://demo:demo@${NOWHERE}/demo`;
  if (/MONGO/.test(name)) return `mongodb://${NOWHERE}/demo`;
  if (/REDIS|KV_/.test(name) && /URL|URI/.test(name)) return /REST/.test(name) ? `http://${NOWHERE}` : `redis://${NOWHERE}`;
  if (/PORT$/.test(name)) return "9";
  // A level a settings check takes from a list (zod's enum): every logger has info
  if (/LOG(?:GING)?_LEVEL$/.test(name)) return "info";
  if (/(?:URL|URI|ENDPOINT|HOST|ORIGIN)$/.test(name)) return `http://${NOWHERE}`;
  if (/EMAIL|_FROM$/.test(name)) return DEMO_EMAIL;
  if (/WEBHOOK/.test(name)) return "whsec_dmliZWdhcmRlbi1kZW1v";
  if (/STRIPE/.test(name)) return /PRICE/.test(name) ? "price_demo" : /PUBLISHABLE|PUBLIC_KEY/.test(name) ? "pk_test_vibegardendemo" : "sk_test_vibegardendemo";
  if (/^CLERK_SECRET_KEY$/.test(name)) return "sk_test_dmliZWdhcmRlbi1kZW1v";
  if (/RESEND/.test(name)) return "re_vibegardendemo";
  if (/OPENAI|ANTHROPIC/.test(name)) return "sk-vibegarden-demo";
  if (/SECRET|JWT|SESSION|PASSWORD|KEY|TOKEN|SALT/.test(name)) return DEMO_SECRET;
  return "demo";
}

// The names of the settings the app reads, the values of those meant for
// its pages, and those a check of settings at start won't do without
// (required). A value meant for the server is never read past its name
export async function settingsOf(ctx, sources) {
  const names = new Set(), shown = {}, required = new Set();
  for (const file of (ctx.files ?? []).filter((f) => /(?:^|\/)\.env(?:\.[\w.]+)?$/.test(f) && !f.includes("/")).sort()) {
    for (const m of ((await ctx.read(file)) ?? "").matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=[ \t]*(.*)$/gm)) {
      names.add(m[1]);
      if (IS_PUBLIC.test(m[1]) && !/example|sample|template/.test(file)) shown[m[1]] = m[2].trim().replace(/^(["'])(.*)\1.*$/, "$2");
    }
  }
  for (const file of sources) {
    const text = await ctx.read(file);
    if (!text || !/env/.test(text)) continue;
    for (const m of text.matchAll(/\b(?:process\.env|import\.meta\.env|env)(?:\.|\[["'])([A-Z][A-Z0-9_]{2,})\b/g)) names.add(m[1]);
    // A list of settings and how each is checked (t3-env, zod)
    for (const m of text.matchAll(/\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\s*:\s*(?:z\.|process\.env)/g)) names.add(m[1]);
    // One checked with no way to be left out: z.string().min(1), .url()
    for (const m of text.matchAll(/\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\s*:\s*(z\.[^\n]*)/g)) if (!/\.(?:optional|nullish|nullable|default|catch)\(|z\.(?:optional|boolean|coerce\.boolean)\b/.test(m[2])) required.add(m[1]);
  }
  for (const own of ["NODE_ENV", "NODE_OPTIONS", "PATH", "HOME", "CI", "VERCEL", "VERCEL_URL", "VERCEL_ENV", "NEXT_RUNTIME", "ANALYZE"]) { names.delete(own); required.delete(own); }
  return { names, shown, required };
}

// ---- Sessions the copy takes for real ----
const b64 = (v) => Buffer.from(typeof v === "string" || Buffer.isBuffer(v) ? v : JSON.stringify(v)).toString("base64url");
// The longest cookie a browser keeps, its name and value together (RFC 6265
// asks at least this much of one; Chromium refuses a longer one outright)
export const COOKIE_MOST = 4096;
const fits = (name, value) => name.length + value.length <= COOKIE_MOST;
const signed = (token, more) => { const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()), body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ ...claims, ...more })}`; return `${body}.${createHmac("sha256", DEMO_SECRET).update(body).digest("base64url")}`; };
// Auth.js keeps its session in a cookie it encrypts itself: version 5 with
// AES-CBC and a tag of its own, version 4 with AES-GCM. The nonce is fixed:
// what it hides is made up
// name: the app's own name for it, where it gives one (the salt, from 5)
export function authJsCookie(claims, version, named = null) {
  const name = named ?? (version >= 5 ? "authjs.session-token" : "next-auth.session-token"), text = JSON.stringify(claims);
  if (version >= 5) {
    const key = Buffer.from(hkdfSync("sha256", DEMO_SECRET, name, `Auth.js Generated Encryption Key (${name})`, 64));
    const head = b64({ alg: "dir", enc: "A256CBC-HS512" }), iv = Buffer.alloc(16, 7), cipher = createCipheriv("aes-256-cbc", key.subarray(32), iv);
    const body = Buffer.concat([cipher.update(text), cipher.final()]), size = Buffer.alloc(8);
    size.writeBigUInt64BE(BigInt(head.length * 8));
    const tag = createHmac("sha512", key.subarray(0, 32)).update(Buffer.concat([Buffer.from(head), iv, body, size])).digest().subarray(0, 32);
    return { name, value: `${head}..${b64(iv)}.${b64(body)}.${b64(tag)}` };
  }
  const key = Buffer.from(hkdfSync("sha256", DEMO_SECRET, "", "NextAuth.js Generated Encryption Key", 32));
  const head = b64({ alg: "dir", enc: "A256GCM" }), iv = Buffer.alloc(12, 7), cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(head));
  const body = Buffer.concat([cipher.update(text), cipher.final()]);
  return { name, value: `${head}..${b64(iv)}.${b64(body)}.${b64(cipher.getAuthTag())}` };
}

// What the copy's server asks, answered. It asks with the made-up account's
// token, which names its role, or with a key of the server's own, which
// doesn't: that one is answered as someone who is no admin
// clerk: the public half of the key its sessions are signed with; stood:
// what else it stands in for, filled in once the code is read (betterAuth:
// a Better Auth server in another repository, src/demo/better-auth.mjs)
async function answering(whos, shapes, clerk, stood = {}) {
  const plain = whos.find((w) => !w.admin) ?? whos[0];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const url = new URL(req.url, "http://127.0.0.1"), text = Buffer.concat(chunks).toString("utf8");
      let body, role = null, answer = null;
      try { body = JSON.parse(text); } catch {}
      try { role = JSON.parse(Buffer.from((req.headers.authorization ?? "").split(".")[1] ?? "", "base64url").toString()).user_role; } catch {}
      const who = whos.find((w) => w.role === role) ?? plain;
      try {
        answer = stood.betterAuth ? betterAuthAnswer({ method: req.method, path: url.pathname, origin: req.headers.origin, cookie: req.headers.cookie }, stood.betterAuth) : null;
        if (!answer) {
          if (isSupabase(url)) answer = await answerSupabase({ method: req.method, url, headers: req.headers, body, text }, who, shapes);
          else if (clerk && url.pathname === "/v1/jwks") answer = { status: 200, body: { keys: [{ ...createPublicKey(clerk).export({ format: "jwk" }), kid: "ins_demo", use: "sig", alg: "RS256" }] } };
          else if (/^\/v1\/users\//.test(url.pathname)) answer = { status: 200, body: clerkUser(url.pathname.includes(`${DEMO_ID}_`) ? whos.find((w) => url.pathname.endsWith(`_${w.role}`)) ?? plain : plain) };
        }
      } catch {}
      if (answer?.empty) answer = answer.empty;
      const said = answer?.text ?? (answer?.body === null || answer?.body === undefined ? "" : JSON.stringify(answer.body));
      res.writeHead(answer?.status ?? 404, { "content-type": "application/json", ...(answer?.headers ?? {}) });
      res.end(req.method === "HEAD" ? "" : said || (answer ? "" : "{}"));
    });
  });
  await new Promise((done, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", done); });
  const port = server.address().port;
  // Also as localhost, the copy's own host, where its cookies go whatever
  // the port: on ::1 too, for whatever localhost is found as first
  const six = createServer(server.listeners("request")[0]);
  await new Promise((done) => { six.once("error", () => done()); six.listen(port, "::1", done); });
  const close = () => { for (const s of [server, six]) { s.closeAllConnections?.(); s.close(() => {}); } };
  return { url: `http://127.0.0.1:${port}`, local: `http://localhost:${port}`, close };
}
// The account as Clerk's server says it, its role in its id
const clerkUser = (who) => ({
  object: "user", id: `${DEMO_ID}_${who.role}`, username: "someone", first_name: DEMO_NAME, last_name: "Example", image_url: "", has_image: false, primary_email_address_id: "idn_demo", primary_phone_number_id: null, primary_web3_wallet_id: null, password_enabled: true, two_factor_enabled: false, external_id: null, banned: false, locked: false,
  email_addresses: [{ object: "email_address", id: "idn_demo", email_address: DEMO_EMAIL, verification: { status: "verified", strategy: "email_code" }, linked_to: [] }], phone_numbers: [], web3_wallets: [], external_accounts: [], saml_accounts: [],
  public_metadata: { role: who.role, onboardingComplete: true }, private_metadata: {}, unsafe_metadata: {}, created_at: 1767225600000, updated_at: 1767225600000, last_sign_in_at: 1767225600000, last_active_at: 1767225600000,
});

// ---- The copy ----
const LEFT = /^(?:node_modules|\.git|\.next|\.nuxt|\.output|\.svelte-kit|\.astro|\.turbo|\.vercel|\.netlify|\.vibegarden|coverage|test-results|playwright-report)$/;
const HELD = /^\.env(?:\.|$)|\.(?:db|sqlite3?|db3|mdb)(?:-\w+)?$|^(?:\.npmrc|\.netrc)$|service-?account.*\.json$|\.(?:pem|p12|key)$/i;
export const isHeld = (name) => HELD.test(name);
async function copyCode(from, to) {
  await cp(from, to, {
    recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true,
    filter: (path) => path === from || (!LEFT.test(basename(path)) && !isHeld(basename(path))),
  });
}
// The packages as the app has them (place-packages.mjs), so what the copy
// prepares for itself (.vite, .cache) is its own
async function linkPackages(from, to, folders) {
  const placed = [];
  for (const folder of folders) {
    const modules = await realpath(join(from, folder, "node_modules")).catch(() => null);
    if (modules) placed.push([join(to, folder, "node_modules"), modules]);
  }
  await placeAll(placed);
}

// Starts the app's copy for these journeys: { url, cookiesFor(who), close }.
// Throws with what stopped it
// What an app is run with so that everything it asks is made up: { env, args,
// cookiesFor, close }. dir: where it runs from, its packages in place; home:
// a folder of its own for what programs keep; ctx and sources: its code, as
// read before its .env files were left out or taken away; clear(): takes
// them away, once their names are read and before anything of the app's
// runs. Used for the
// private copy below and, once the person has asked for one, for a version
// of the app from before or after a change (src/change-copy.mjs). Its
// database, where it has one of its own (src/demo/database.mjs), is said in
// database (the Dev panel's words), whether its lists were given sample rows
// (samples) in sampled, and why it couldn't be made in
// noDatabase; the sessions it makes for each person in sessions (words too)
export async function furnish({ dir, home, url, framework, ctx, sources, demo, journeys, samples = false, clear = async () => {} }) {
  const whos = journeys.filter((j) => j !== "guest").map((j) => demoWho(j, journeys, demo.shapes));
  const keys = demo.uses.clerk ? generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } }) : null;
  const stood = {}, answers = await answering(whos, demo.shapes, keys?.publicKey, stood);
  let database = null;
  try {
    const at = { answers: answers.url, url }, { names, shown, required } = await settingsOf(ctx, sources), env = {};
    const sealed = await readSealed(ctx, sources), elsewhere = await betterAuthElsewhere(ctx, sources);
    await clear();
    // A setting for its pages with no value of the app's stays empty, unless
    // its settings check would refuse to start without one
    for (const name of names) env[name] = shown[name] && !/SUPABASE\w*URL$/.test(name) && !/^https?:\/\/(?:localhost|127\.0\.0\.1)/.test(shown[name]) ? shown[name] : IS_PUBLIC.test(name) && !shown[name] && !/SUPABASE/.test(name) && !required.has(name) ? shown[name] ?? "" : madeUp(name, at);
    // A Better Auth server in another repository: the copy answers its
    // address, with the made-up people's sessions
    for (const [name, path] of elsewhere.names) env[name] = `${answers.local}${path}`;
    if (elsewhere.cookie) stood.betterAuth = { cookie: elsewhere.cookie, whos, shapes: demo.shapes };
    // A secret the code signs or seals a session with is ours, whatever its name
    for (const name of sealed.secrets) env[name] = DEMO_SECRET;
    // Read by Auth.js, Clerk and settings checks whether or not the app names them
    Object.assign(env, { AUTH_SECRET: DEMO_SECRET, NEXTAUTH_SECRET: DEMO_SECRET, NEXTAUTH_URL: url, AUTH_TRUST_HOST: "true", SKIP_ENV_VALIDATION: "1" });
    // What a database's own library looks for when the app names no address:
    // else it would be the one on this computer
    for (const [name, value] of Object.entries({ DATABASE_URL: madeUp("DATABASE_URL", at), PGHOST: "127.0.0.1", PGPORT: "9", MYSQL_HOST: "127.0.0.1", MYSQL_TCP_PORT: "9", REDIS_URL: madeUp("REDIS_URL", at), MONGODB_URI: madeUp("MONGODB_URI", at) })) env[name] ??= value;
    // A key for its pages that names a host nothing reaches, where the app
    // had none: Clerk refuses to start without one
    if (keys) for (const name of [...names, "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]) if (/CLERK_PUBLISHABLE_KEY$/.test(name) && !env[name]) env[name] = CLERK_KEY;
    if (keys) Object.assign(env, { CLERK_SECRET_KEY: madeUp("CLERK_SECRET_KEY", at), CLERK_JWT_KEY: keys.publicKey, CLERK_API_URL: answers.url, CLERK_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_CLERK_TELEMETRY_DISABLED: "1" });
    const needed = Object.fromEntries(["PATH", "LANG", "LC_ALL", "TMPDIR", "SHELL", "SystemRoot", "ComSpec", "PATHEXT"].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
    const auth = Math.max(await installedAt(dir, "next-auth"), await installedAt(dir, "@auth/core") ? 5 : 0);
    const own = { ...needed, ...env, HOME: home, USERPROFILE: home, NODE_ENV: "development", BROWSER: "none", NEXT_TELEMETRY_DISABLED: "1", ASTRO_TELEMETRY_DISABLED: "1", NUXT_TELEMETRY_DISABLED: "1", VIBEGARDEN_DEMO: "1" };
    // Its own database, where its data is one a copy can have. One that
    // can't be made leaves the address nowhere, as before
    let noDatabase = null;
    try {
      database = await makeDatabase({ dir, home, ctx, sources, shapes: demo.shapes, journeys, env: own, secret: DEMO_SECRET, found: await databaseOf(ctx), copy: true, samples });
      if (database) Object.assign(own, database.env);
    } catch (error) { noDatabase = firstLine(error); }
    const cookiesFor = (who) => {
      // In its own database each user is a person of their own
      const me = database?.people.get(who.journey), row = database?.cookie(who);
      const claims = { sub: me?.id ?? DEMO_ID, id: me?.id ?? DEMO_ID, name: DEMO_NAME, email: me?.email ?? DEMO_EMAIL, picture: null, role: who.role, isAdmin: who.admin, iat: 1767225600, exp: 4070908800, jti: "vibegarden-demo" };
      const all = sessionCookies("127", who, demo.shapes);
      // Auth.js with a database names the session row, not a token
      if (auth) all.push(row?.style === "authjs" ? { name: authJsCookie(claims, auth, sealed.authjsCookie).name, value: row.token } : authJsCookie(claims, auth, sealed.authjsCookie));
      if (row?.name) all.push({ name: row.name, value: row.value });
      // A Better Auth server elsewhere, which the copy answers: their session's
      if (elsewhere.cookie && !all.some((c) => c.name === elsewhere.cookie)) { const token = sessionToken(who); all.push({ name: elsewhere.cookie, value: encodeURIComponent(`${token}.${createHmac("sha256", DEMO_SECRET).update(token).digest("base64")}`) }); }
      // A session that holds the whole made-up person, or who they are
      // alone where the whole would be longer than a browser keeps
      const payload = sessionPayload(who, demo.shapes, me), fitted = (name, make) => { const value = make(payload); return fits(name, value) ? value : make(leanPayload(payload)); };
      // iron-session's, sealed with the secret its password names
      for (const { cookie } of sealed.iron) if (!all.some((c) => c.name === cookie)) all.push({ name: cookie, value: fitted(cookie, (p) => ironSeal(p, DEMO_SECRET)) });
      if (keys) {
        const body = [b64({ alg: "RS256", cat: CLERK_SESSION, typ: "JWT", kid: "ins_demo" }), b64({ azp: url, iss: clerkIssuer(shown), sub: `${DEMO_ID}_${who.role}`, sid: "sess_demo", iat: 1767225600, nbf: 1767225600, exp: 4070908800, v: 2, metadata: { role: who.role, onboardingComplete: true }, publicMetadata: { role: who.role }, role: who.role, o: { id: "org_demo", slg: "example", rol: who.admin ? "admin" : "member" } })].join(".");
        all.push({ name: "__session", value: `${body}.${createSign("RSA-SHA256").update(body).sign(keys.privateKey, "base64url")}` }, { name: "__client_uat", value: "1767225600" }, { name: "__clerk_db_jwt", value: "dvb_demo" });
      }
      // A token the app signs itself, under the cookies its code reads
      for (const [name, value] of Object.entries(demo.seedsFor(who).cookies)) {
        if (all.some((c) => c.name === name)) continue;
        all.push({ name, value: /^[\w-]+\.[\w-]+\.[\w-]+$/.test(value) ? fitted(name, (p) => signed(value, p)) : value });
      }
      // One a browser refuses would fail every page it is set for
      return all.filter((c) => fits(c.name, c.value));
    };
    const held = database;
    // Which sessions it made, for the Dev panel
    const anyone = whos[0], tokens = anyone ? Object.values(demo.seedsFor(anyone).cookies).some((v) => /^[\w-]+\.[\w-]+\.[\w-]+$/.test(v)) : false;
    const made = [
      demo.uses.supabase && "Supabase’s",
      auth && (database?.sessions === "authjs" ? "Auth.js’s, a row in its database" : "Auth.js’s sealed token"),
      database?.sessions === "better-auth" && "Better Auth’s, a row in its database",
      elsewhere.cookie && "Better Auth’s, answered by the copy in place of its server elsewhere",
      database?.sessions === "lucia" && "Lucia’s, a row in its database",
      sealed.iron.length && "iron-session’s sealed cookie",
      tokens && "a token the app signs itself",
      keys && "Clerk’s token, signed with a key of the copy’s own",
    ].filter(Boolean);
    return {
      env: own, args: await linkedArgs(dir, framework), cookiesFor,
      database: databaseWords(database), sampled: !!database?.sampled, ...(noDatabase ? { noDatabase } : {}), sessions: made.length ? made.join("; ") : null,
      close: () => { answers.close(); held?.close().catch(() => {}); },
    };
  } catch (error) { answers.close(); await database?.close().catch(() => {}); throw error; }
}
const installedAt = async (dir, name) => Number.parseInt(await readFile(join(dir, "node_modules", name, "package.json"), "utf8").then((t) => JSON.parse(t).version, () => "0"), 10);
// Next 16, and the canaries before it, serve with Turbopack, which takes no
// linked package: webpack where the installed Next offers it. The same rule
// as the one that gives them 16's Turbopack rules (nextLikeSixteen), and
// else by the option its own command line offers, for an earlier canary
const versionAt = async (dir, name) => readFile(join(dir, "node_modules", name, "package.json"), "utf8").then((t) => JSON.parse(t).version.split(".").map((n) => Number.parseInt(n, 10)), () => [0, 0]);
export const linkedArgs = async (dir, framework) => {
  if (framework !== "next") return [];
  if (!nextLikeSixteen(await versionAt(dir, "next"))) {
    const cli = await readFile(join(dir, "node_modules", "next", "dist", "bin", "next"), "utf8").catch(() => "");
    if (!/\.option\(\s*['"]--webpack['"]/.test(cli)) { if (await withoutTurbopack(dir)) await styledByWebpack(dir); return []; }
  }
  await withoutTurbopack(dir); // Next refuses --webpack beside its script's own --turbopack
  await styledByWebpack(dir);
  return ["--webpack"];
};
// An earlier Next serves with webpack unless its script asks for Turbopack
// ("next dev --turbopack", as create-next-app writes it for Next 15): the copy's
// own script doesn't. dir is a copy, never the app's own folder
async function withoutTurbopack(dir) {
  const at = join(dir, "package.json"), text = await readFile(at, "utf8").catch(() => ""), pkg = (() => { try { return JSON.parse(text); } catch { return null; } })();
  let had = false;
  for (const [name, script] of Object.entries(pkg?.scripts ?? {})) {
    const plain = typeof script === "string" && script.replace(/(\bnext\s+dev\b[^&|;]*?)\s--turbo(?:pack)?(?=\s|$)/g, "$1");
    if (plain && plain !== script) { pkg.scripts[name] = plain; had = true; }
  }
  if (had) await writeFile(at, `${JSON.stringify(pkg, null, 2)}\n`);
  return had;
}
// Turbopack reads a postcss.config.js written as a module whatever the package
// is; with webpack Next reads it as one only by its name, and every page
// fails. dir is a copy, never the app's own folder
async function styledByWebpack(dir) {
  const at = join(dir, "postcss.config.js"), text = await readFile(at, "utf8").catch(() => "");
  if (!/^\s*export\s+default\b/m.test(text)) return;
  const { type } = await readFile(join(dir, "package.json"), "utf8").then(JSON.parse).catch(() => ({}));
  if (type !== "module") await rename(at, join(dir, "postcss.config.mjs")).catch(() => {});
}
// What its demo login opens the pages of an app run so with
export const inCopy = (demo, furnished) => ({ ...demo, supabaseRefs: [], cookiesFor: furnished.cookiesFor, inCopy: true, sampled: !!furnished.sampled });

// The app run once more from a private copy of its code: { url, cookiesFor,
// database, noDatabase, sessions, close }, the last three as furnish says them
export async function startCopy({ repo, app = null, out, ctx, sources, demo, journeys, samples = false, signal }) {
  const dir = app ? join(repo, app) : repo, pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8")), serve = serverOf(pkg);
  if (!serve) throw new Error("This app’s server can’t be run as a copy");
  await mkdir(join(out, "demo"), { recursive: true, mode: 0o700 });
  const scratch = await mkdtemp(join(await realpath(join(out, "demo")), `copy-${process.pid}-`)), root = join(scratch, "app"), home = join(root, app ?? "");
  let server = null, furnished = null;
  const close = async () => {
    server?.end();
    if (server) await Promise.race([server.exited, delay(2000, undefined, { ref: false })]);
    furnished?.close();
    await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  };
  try {
    await copyCode(repo, root);
    await linkPackages(repo, root, new Set(["", app ?? ""]));
    signal?.throwIfAborted();
    const port = await freePort(), url = `http://${serve.host}:${port}`;
    furnished = await furnish({ dir: home, home: scratch, url, framework: serve.framework, ctx, sources, demo, journeys, samples });
    const bin = join(home, "node_modules", ".bin", serve.bin);
    server = keptProcess(process.platform === "win32" ? `${bin}.cmd` : bin, [...serve.args(port), ...furnished.args], { cwd: home, quiet: true, env: { ...furnished.env, PORT: String(port) } });
    for (const end = Date.now() + OPEN_MS; ;) {
      signal?.throwIfAborted();
      const stopped = await Promise.race([server.exited, delay(250, null)]);
      if (stopped) throw new Error("The copy of the app stopped before it opened");
      const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20000) }).catch(() => null);
      if (response) { await response.body?.cancel().catch(() => {}); break; }
      if (Date.now() > end) throw new Error("The copy of the app took too long to open");
    }
    // Its first page compiled before its pictures wait on it
    if (serve.framework === "next") await warmUp(url, { ms: OPEN_MS, signal });
    return { url, cookiesFor: furnished.cookiesFor, sampled: furnished.sampled, database: furnished.database, noDatabase: furnished.noDatabase ?? null, sessions: furnished.sessions, close };
  } catch (error) { await close(); throw error; }
}
// A Clerk key for an app's pages that names a host no request reaches
export const CLERK_KEY = `pk_test_${Buffer.from("clerk.example.test$").toString("base64")}`;
// What Clerk's tokens call one that is a browser's session
const CLERK_SESSION = "cl_B7d4PD111AAA";
const clerkIssuer = (shown) => { const key = Object.entries(shown).find(([k]) => /CLERK_PUBLISHABLE_KEY/.test(k))?.[1] ?? ""; return `https://${Buffer.from(key.replace(/^pk_(?:test|live)_/, ""), "base64").toString().replace(/\$$/, "") || "clerk.example.test"}`; };

// Copies a garden that ended before it could tidy left behind
export async function sweepDemoCopies(out) {
  for (const name of await readdir(join(out, "demo")).catch(() => [])) {
    const pid = Number(/^copy-(\d+)-/.exec(name)?.[1]);
    if (pid && !alive(pid)) await rm(join(out, "demo", name), { recursive: true, force: true }).catch(() => {});
  }
}
