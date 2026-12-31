// Sessions a copy of the app signs or seals itself (E6): Auth.js's sealed
// token checked with the library's own decode, iron-session's seal with its
// own unseal, the secrets and cookies read from the code, a token the app
// signs with jose or jsonwebtoken, Clerk's key for an app that had none, and
// Neon's driver standing in for the copy's own database
import assert from "node:assert/strict";
import { createDecipheriv, createHmac, hkdfSync } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { decode } from "@auth/core/jwt";
import { unsealData } from "iron-session";
import { DEMO_EMAIL, DEMO_ID, demoWho } from "../src/demo/account.mjs";
import { nextLikeSixteen } from "../src/util.mjs";
import { CLERK_KEY, COOKIE_MOST, DEMO_SECRET, authJsCookie, canCopy, furnish, linkedArgs, serverOf } from "../src/demo/copy.mjs";
import { NEON, serveNeon, standInNeon } from "../src/demo/neon.mjs";
import { readDemo } from "../src/demo/read.mjs";
import { ironSeal, readSealed, sessionPayload } from "../src/demo/sealed.mjs";
import { placePackages } from "../src/place-packages.mjs";
import { appContext, walk } from "../src/routes/files.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const base = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-copy-sessions-")));
test.after(() => rm(base, { recursive: true, force: true }));
let n = 0;
async function appOf(files) {
  const dir = join(base, `app${n++}`);
  for (const [file, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), typeof text === "string" ? text : JSON.stringify(text));
  }
  const files_ = await walk(dir);
  return { dir, ctx: appContext(dir, files_), sources: files_.filter((f) => /\.[jt]sx?$/.test(f)) };
}
const pkg = (deps) => ({ name: "app", private: true, scripts: { dev: "next dev" }, dependencies: { next: "15", ...deps } });
const CLAIMS = { sub: DEMO_ID, email: DEMO_EMAIL, role: "member", exp: 4070908800 };

test("Auth.js 5's session token is sealed as the library seals it, under its own name or the app's, and its own decode reads it", async () => {
  const plain = authJsCookie(CLAIMS, 5);
  assert.equal(plain.name, "authjs.session-token");
  assert.deepEqual(await decode({ token: plain.value, secret: DEMO_SECRET, salt: plain.name }), CLAIMS);
  const named = authJsCookie(CLAIMS, 5, "acme.session");
  assert.equal(named.name, "acme.session");
  assert.deepEqual(await decode({ token: named.value, secret: DEMO_SECRET, salt: "acme.session" }), CLAIMS, "the cookie's name is its salt");
  await assert.rejects(decode({ token: named.value, secret: DEMO_SECRET, salt: plain.name }), "under another name it is no session");
  await assert.rejects(decode({ token: plain.value, secret: "someone-else's-secret", salt: plain.name }));
});

test("NextAuth 4's is sealed with its own key: HKDF of the secret with no salt, A256GCM", () => {
  // As next-auth 4's jwt/index.js decodes it
  const cookie = authJsCookie(CLAIMS, 4), [head, , iv, body, tag] = cookie.value.split(".");
  assert.equal(cookie.name, "next-auth.session-token");
  assert.deepEqual(JSON.parse(Buffer.from(head, "base64url")), { alg: "dir", enc: "A256GCM" });
  const key = Buffer.from(hkdfSync("sha256", DEMO_SECRET, "", "NextAuth.js Generated Encryption Key", 32));
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAAD(Buffer.from(head));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  assert.deepEqual(JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString()), CLAIMS);
});

test("iron-session's cookie is sealed as it seals it, and its own unseal reads it with the password and no other", async () => {
  const { ctx } = await appOf({ "package.json": pkg({ "iron-session": "8" }) }), { shapes } = await readDemo(ctx, []);
  const payload = sessionPayload(demoWho("member", ["guest", "member"], shapes), shapes);
  const sealed = ironSeal(payload, DEMO_SECRET);
  assert.match(sealed, /^Fe26\.2\*1\*[0-9a-f]{64}\*[\w-]+\*[\w-]+\*\*[0-9a-f]{64}\*[\w-]+~2$/, "version 2, no time of ending");
  assert.equal(ironSeal(payload, DEMO_SECRET), sealed, "the same each time: nothing random, no clock");
  const read = await unsealData(sealed, { password: DEMO_SECRET });
  assert.equal(read.isLoggedIn, true);
  assert.equal(read.email, DEMO_EMAIL);
  assert.equal(read.user.email, DEMO_EMAIL);
  assert.deepEqual(await unsealData(sealed, { password: "someone-else's-password-of-32-chars-at-least" }), {}, "another password reads nothing");
});

test("the code says which cookie a session is sealed in and which settings sign one, and a secret written in the code is left alone", async () => {
  const { ctx, sources } = await appOf({
    "lib/session.ts": 'import { getIronSession } from "iron-session";\nconst COOKIE = "acme_session";\nexport const options = { password: process.env.COOKIE_PW as string, cookieName: COOKIE };\n',
    "lib/other.ts": 'import { sealData } from "iron-session";\nexport const more = { cookieName: "second", password: "a-password-written-in-the-code-itself-0000" };\n',
    "lib/jwt.ts": 'import { jwtVerify } from "jose";\nimport jwt from "jsonwebtoken";\nconst key = new TextEncoder().encode(process.env.APP_SIGNING);\nexport const check = (t: string) => jwt.verify(t, process.env.TOKEN_HMAC!);\n',
    "auth.ts": 'export const { auth } = NextAuth({ secret: process.env.MY_AUTH_SALT, cookies: { sessionToken: { name: "acme.session", options: {} } } });\n',
    "lib/plain.ts": "export const theme = process.env.THEME_COLOR;\n",
  });
  const read = await readSealed(ctx, sources);
  assert.deepEqual(read.iron.map((i) => i.cookie).sort(), ["acme_session", "second"]);
  assert.deepEqual(read.secrets, ["APP_SIGNING", "COOKIE_PW", "MY_AUTH_SALT", "TOKEN_HMAC"], "not THEME_COLOR, and no secret from the code's own text");
  assert.equal(read.authjsCookie, "acme.session");
});

test("a copy gives each secret the code signs with the copy's own, and each person a cookie sealed or signed with it", async (t) => {
  const { dir, ctx, sources } = await appOf({
    "package.json": pkg({ "iron-session": "8", jsonwebtoken: "9" }),
    ".env": "COOKIE_PW=the-person's-own-password-not-for-the-copy\nAPP_SIGNING=the-person's-own\n",
    "lib/session.ts": 'import { getIronSession } from "iron-session";\nimport { cookies } from "next/headers";\nexport const options = { password: process.env.COOKIE_PW as string, cookieName: "acme_session" };\nexport const get = async () => getIronSession(await cookies(), options);\n',
    "lib/token.ts": 'import jwt from "jsonwebtoken";\nimport { cookies } from "next/headers";\nexport async function me() { const t = (await cookies()).get("token")?.value; return t ? jwt.verify(t, process.env.APP_SIGNING!) : null; }\n',
  });
  const demo = await readDemo(ctx, sources), journeys = ["guest", "member"];
  const furnished = await furnish({ dir, home: join(dir, ".."), url: "http://localhost:4000", framework: "next", ctx, sources, demo, journeys });
  t.after(() => furnished.close());
  assert.equal(furnished.env.COOKIE_PW, DEMO_SECRET, "a name only the code says is a secret");
  assert.equal(furnished.env.APP_SIGNING, DEMO_SECRET);
  assert.equal(furnished.sessions, "iron-session’s sealed cookie; a token the app signs itself", "the Dev panel says which it made");
  const cookies = furnished.cookiesFor(demoWho("member", journeys, demo.shapes));
  const iron = cookies.find((c) => c.name === "acme_session");
  assert.equal((await unsealData(iron.value, { password: furnished.env.COOKIE_PW })).email, DEMO_EMAIL);
  const token = cookies.find((c) => c.name === "token").value, [head, body, mac] = token.split(".");
  assert.equal(createHmac("sha256", furnished.env.APP_SIGNING).update(`${head}.${body}`).digest("base64url"), mac, "HS256 with the copy's secret");
  const claims = JSON.parse(Buffer.from(body, "base64url"));
  assert.equal(claims.user.email, DEMO_EMAIL);
  assert.ok(Date.parse(claims.expires) > Date.parse("2090-01-01"), "a session the app reads an end from is far from ending");
  assert.equal(canCopy(JSON.parse(await readFile(join(dir, "package.json"), "utf8"))), true, "iron-session is one a copy can sign");
});

test("a person too large for a cookie is signed into it as who they are alone, so the browser takes it", async (t) => {
  // A profile of 120 fields: the whole person signed into the token would be
  // longer than a browser keeps, and setting it would fail every page
  const fields = Array.from({ length: 120 }, (_, i) => `  companyDescriptionField${String(i).padStart(3, "0")}: string;`).join("\n");
  const { dir, ctx, sources } = await appOf({
    "package.json": pkg({ jsonwebtoken: "9" }), ".env": "APP_SIGNING=the-person's-own\n",
    "lib/user.ts": `export interface User {\n${fields}\n}\n`,
    "lib/token.ts": 'import jwt from "jsonwebtoken";\nimport { cookies } from "next/headers";\nexport async function me() { const t = (await cookies()).get("token")?.value; return t ? jwt.verify(t, process.env.APP_SIGNING!) : null; }\n',
  });
  const demo = await readDemo(ctx, sources), journeys = ["guest", "member"], who = demoWho("member", journeys, demo.shapes);
  assert.ok(JSON.stringify(sessionPayload(who, demo.shapes)).length > COOKIE_MOST, "the whole person doesn't fit");
  const furnished = await furnish({ dir, home: join(dir, ".."), url: "http://localhost:4000", framework: "next", ctx, sources, demo, journeys });
  t.after(() => furnished.close());
  const cookies = furnished.cookiesFor(who), token = cookies.find((c) => c.name === "token")?.value;
  assert.ok(token, "kept, not left out");
  assert.ok(cookies.every((c) => c.name.length + c.value.length <= COOKIE_MOST), "every cookie one a browser keeps");
  const [head, body, mac] = token.split(".");
  assert.equal(createHmac("sha256", furnished.env.APP_SIGNING).update(`${head}.${body}`).digest("base64url"), mac, "still signed with the copy's secret");
  const claims = JSON.parse(Buffer.from(body, "base64url"));
  assert.deepEqual([claims.sub, claims.email, claims.role, claims.isLoggedIn, claims.user, claims.companyDescriptionField000], [DEMO_ID, DEMO_EMAIL, "member", true, undefined, undefined], "who they are, and none of their profile");
});

test("Clerk in a copy: a key for its pages that names nowhere, where the app had none, and its session signed with the copy's own key", async (t) => {
  const { dir, ctx, sources } = await appOf({ "package.json": pkg({ "@clerk/nextjs": "6" }), ".env.example": "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=\nCLERK_SECRET_KEY=\n", "middleware.ts": 'import { clerkMiddleware } from "@clerk/nextjs/server";\nexport default clerkMiddleware();\n' });
  const demo = await readDemo(ctx, sources), journeys = ["guest", "member"];
  const furnished = await furnish({ dir, home: join(dir, ".."), url: "http://localhost:4000", framework: "next", ctx, sources, demo, journeys });
  t.after(() => furnished.close());
  assert.equal(furnished.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, CLERK_KEY);
  assert.equal(furnished.sessions, "Clerk’s token, signed with a key of the copy’s own");
  assert.match(Buffer.from(CLERK_KEY.slice("pk_test_".length), "base64").toString(), /^clerk\.example\.test\$$/);
  assert.match(furnished.env.CLERK_JWT_KEY, /BEGIN PUBLIC KEY/, "its sessions are checked with the copy's key, with no call to Clerk");
  const session = furnished.cookiesFor(demoWho("member", journeys, demo.shapes)).find((c) => c.name === "__session").value;
  assert.equal(JSON.parse(Buffer.from(session.split(".")[1], "base64url")).iss, "https://clerk.example.test");
});

test("a copy finds its app's server in the scripts its dev script runs, and serves Next with webpack wherever that Next offers it", async () => {
  assert.equal(serverOf({ scripts: { dev: "run-p db dev:*", "dev:next": "next dev", "dev:db": "pglite-server" } })?.framework, "next");
  assert.equal(serverOf({ scripts: { dev: "run-p db dev:*", "dev:spotlight": "spotlight" } }), null);
  const at = async (version, cli) => (await appOf({ "node_modules/next/package.json": { name: "next", version }, "node_modules/next/dist/bin/next": cli })).dir;
  assert.deepEqual(await linkedArgs(await at("16.0.1", ""), "next"), ["--webpack"]);
  assert.deepEqual(await linkedArgs(await at("15.6.0-canary.59", "program.command('dev').option('--turbopack', 'x').option('--webpack', 'Starts development mode using webpack.')"), "next"), ["--webpack"], "a canary that serves with Turbopack");
  assert.deepEqual(await linkedArgs(await at("15.1.0", "program.command('dev').option('--turbo', 'x')"), "next"), []);
  // One whose script asks for Turbopack, which takes no linked package, serves with webpack without it
  const { dir: turbo } = await appOf({ "package.json": { name: "app", scripts: { dev: "next dev --turbopack -p 3001", "dev:web": "FAST=1 next dev --turbo", build: "next build --turbopack" } }, "node_modules/next/package.json": { name: "next", version: "15.1.0" } });
  assert.deepEqual(await linkedArgs(turbo, "next"), []);
  assert.deepEqual(JSON.parse(await readFile(join(turbo, "package.json"), "utf8")).scripts, { dev: "next dev -p 3001", "dev:web": "FAST=1 next dev", build: "next build --turbopack" });
  // Next 16 refuses --webpack beside its script's own --turbopack
  const { dir: turbo16 } = await appOf({ "package.json": { name: "app", scripts: { dev: "next dev --turbo" } }, "node_modules/next/package.json": { name: "next", version: "16.5.3" } });
  assert.deepEqual(await linkedArgs(turbo16, "next"), ["--webpack"]);
  assert.deepEqual(JSON.parse(await readFile(join(turbo16, "package.json"), "utf8")).scripts, { dev: "next dev" });
  // The same rule as 16's Turbopack rules in withVibegarden: 15.6 by its version alone
  assert.deepEqual(await linkedArgs(await at("15.6.0-canary.12", ""), "next"), ["--webpack"]);
  assert.deepEqual([[16, 0], [15, 6], [15, 5], [14, 2], []].map(nextLikeSixteen), [true, true, false, false, false]);
});

test("a postcss.config.js written as a module gets the name webpack reads it by, in the copy, and no other config does", async (t) => {
  const MODULE = 'const config = { plugins: {} };\n\nexport default config;\n', names = async (files, version = "16.0.1") => {
    const dir = await tempFolder(t, "postcss", { "package.json": {}, "node_modules/next/package.json": { version }, ...files });
    await linkedArgs(dir, "next");
    return (await readdir(dir)).filter((name) => name.startsWith("postcss"));
  };
  assert.deepEqual(await names({ "postcss.config.js": MODULE }), ["postcss.config.mjs"]);
  assert.deepEqual(await names({ "postcss.config.js": "module.exports = { plugins: {} };\n" }), ["postcss.config.js"]);
  assert.deepEqual(await names({ "postcss.config.js": MODULE, "package.json": { type: "module" } }), ["postcss.config.js"], "read as one already");
  assert.deepEqual(await names({ "postcss.config.js": MODULE }, "15.1.0"), ["postcss.config.js"], "webpack all along: as the app has it");
});

// The copy's node_modules as startCopy makes it: a folder of links to the app's
async function copyWithNeon() {
  const { dir: app } = await appOf({ "node_modules/@neondatabase/serverless/package.json": { name: NEON, version: "1.0.0" }, "node_modules/@neondatabase/other/package.json": { name: "@neondatabase/other" } });
  const copy = join(base, `copy${n++}`);
  await mkdir(join(copy, "node_modules"), { recursive: true });
  for (const entry of await readdir(join(app, "node_modules"))) await symlink(join(app, "node_modules", entry), join(copy, "node_modules", entry), "dir");
  return { app, copy };
}

test("Neon's driver in a copy reaches the copy's own database: its queries, values read as pg reads them, a transaction, and Postgres's errors", async (t) => {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = await PGlite.create("memory://");
  await db.exec(`create table "user" (id text primary key, email text not null unique, seen timestamptz not null, born date, visits int8, roles text[], prefs jsonb, admin boolean);
    insert into "user" values ('u1', '${DEMO_EMAIL}', '2026-01-01 00:00:00+00', '2000-02-03', 12, '{member,"x,y"}', '{"theme":"dark"}', false);`);
  const served = await serveNeon(db);
  t.after(async () => { served.close(); await db.close(); });
  const { app, copy } = await copyWithNeon();
  assert.equal(await standInNeon(copy, served.url), true);
  // The app's own folder is as it was: only the copy's link was replaced
  assert.equal(JSON.parse(await readFile(join(app, "node_modules/@neondatabase/serverless/package.json"), "utf8")).version, "1.0.0");
  assert.ok((await lstat(join(copy, "node_modules/@neondatabase/other"))).isSymbolicLink(), "the scope's other packages still linked");
  const driver = createRequire(join(copy, "index.js"))(NEON);
  const sql = driver.neon("postgresql://u:p@ep-made-up.neon.tech/db");
  const [row] = await sql`select * from "user" where id = ${"u1"}`;
  assert.equal(row.email, DEMO_EMAIL);
  assert.ok(row.seen instanceof Date && row.seen.toISOString() === "2026-01-01T00:00:00.000Z");
  assert.equal(row.visits, "12", "int8 stays text, as pg gives it");
  assert.deepEqual(row.roles, ["member", "x,y"]);
  assert.deepEqual(row.prefs, { theme: "dark" });
  assert.equal(row.admin, false);
  const full = await sql.query('select id, admin from "user"', [], { arrayMode: true, fullResults: true });
  assert.deepEqual(full.rows, [["u1", false]]);
  assert.deepEqual(full.fields.map((f) => f.name), ["id", "admin"]);
  // A type parser the caller gives (Drizzle keeps dates as text)
  const own = { getTypeParser: (oid) => (oid === 1184 ? (v) => `raw:${v}` : (v) => v) };
  assert.match((await sql.query('select seen from "user"', [], { types: own }))[0].seen, /^raw:2026-01-01 00:00:00\+00/);
  const pool = new driver.Pool({ connectionString: "postgresql://u:p@ep-made-up.neon.tech/db" });
  assert.deepEqual((await pool.query({ text: 'select email from "user" where id = $1', values: ["u1"], rowMode: "array" })).rows, [[DEMO_EMAIL]]);
  const client = await pool.connect();
  assert.equal((await client.query("select 1 + 1 as two")).rows[0].two, 2);
  client.release();
  // Queries are made unrun, so a transaction holds them all
  const [, after] = await sql.transaction([sql`update "user" set admin = true where id = ${"u1"}`, sql`select admin from "user"`]);
  assert.deepEqual(after, [{ admin: true }]);
  await assert.rejects(sql`insert into "user" (id, email, seen) values ('u2', ${DEMO_EMAIL}, now())`, (error) => error.code === "23505" && error.name === "NeonDbError", "Postgres's own error, with its code");
});

test("Neon's stand-in takes the driver's place where the copy has its files as hard links, and the app's stay as they were", async () => {
  const { app } = await copyWithNeon(), copy = join(base, `copy${n++}`), own = join(app, "node_modules/@neondatabase/serverless/package.json");
  await mkdir(copy);
  assert.equal(await standInNeon(app, "http://127.0.0.1:9/sql"), false, "files with one name alone are the app's own");
  await placePackages(join(app, "node_modules"), join(copy, "node_modules"), { inside: true });
  assert.equal(await standInNeon(copy, "http://127.0.0.1:9/sql"), true);
  assert.equal(JSON.parse(await readFile(own, "utf8")).version, "1.0.0");
  assert.equal(JSON.parse(await readFile(join(copy, "node_modules/@neondatabase/serverless/package.json"), "utf8")).version, "0.0.0-vibegarden");
});

test("Neon's stand-in is never written through a link: a node_modules that is the app's own is left alone", async () => {
  const { app } = await copyWithNeon();
  const copy = join(base, `copy${n++}`);
  await mkdir(copy);
  await symlink(join(app, "node_modules"), join(copy, "node_modules"), "dir");
  assert.equal(await standInNeon(copy, "http://127.0.0.1:9/sql"), false);
  assert.equal(JSON.parse(await readFile(join(app, "node_modules/@neondatabase/serverless/package.json"), "utf8")).version, "1.0.0");
  const { dir: other } = await appOf({ "node_modules/left-pad/package.json": { name: "left-pad" } });
  assert.equal(await standInNeon(other, "http://127.0.0.1:9/sql"), false, "an app without the driver gets nothing");
});

// ---- F4 ----
// A Better Auth client whose server is in another repository, as an app
// has it: its address a setting named in a constant, and its own server
// asking that address who is signed in
const ELSEWHERE = {
  "package.json": pkg({ "better-auth": "1", "next-intl": "4" }),
  ".env.example": "API_URL=http://localhost:4000\nNEXT_PUBLIC_AUTH_URL=http://localhost:4000/api/auth\n",
  "services/auth-client.ts": 'import { createAuthClient } from "better-auth/react";\nconst authUrl = process.env.NEXT_PUBLIC_AUTH_URL;\nconst authClient = authUrl ? createAuthClient({ baseURL: authUrl }) : null;\nexport const useSession = authClient?.useSession;\n',
  "services/auth-server.ts": 'import { headers } from "next/headers";\nexport const getSession = async () => {\n  const response = await fetch(`${process.env.NEXT_PUBLIC_AUTH_URL}/get-session`, { headers: { cookie: (await headers()).get("cookie") || "" } });\n  return response.ok ? response.json() : null;\n};\n',
  "proxy.ts": 'import { getSessionCookie } from "better-auth/cookies";\nexport default function proxy(request) { return getSessionCookie(request) ? null : Response.redirect("/login"); }\n',
};

test("a Better Auth server in another repository: the copy answers its address with the made-up person's session, by the cookie it made them", async (t) => {
  const { betterAuthElsewhere } = await import("../src/demo/better-auth.mjs");
  const { dir, ctx, sources } = await appOf(ELSEWHERE);
  const found = await betterAuthElsewhere(ctx, sources);
  assert.deepEqual([...found.names], [["NEXT_PUBLIC_AUTH_URL", "/api/auth"]], "the client's address, through the name it is given to; the path its value had");
  assert.equal(found.cookie, "better-auth.session_token");
  const own = await appOf({ ...ELSEWHERE, "lib/auth.ts": 'import { betterAuth } from "better-auth";\nexport const auth = betterAuth({ database: pool });\n' });
  assert.equal((await betterAuthElsewhere(own.ctx, own.sources)).names.size, 0, "a server of its own is the app's own address");
  assert.equal(canCopy(JSON.parse(await readFile(join(dir, "package.json"), "utf8"))), true, "Better Auth with no database of the app's: its server is elsewhere");
  assert.equal(canCopy({ ...pkg({ "better-auth": "1", mongodb: "6" }) }), false, "one on a database a copy can't have");

  const demo = await readDemo(ctx, sources), journeys = ["guest", "member", "admin"];
  const furnished = await furnish({ dir, home: join(dir, ".."), url: "http://localhost:4100", framework: "next", ctx, sources, demo, journeys });
  t.after(() => furnished.close());
  const at = furnished.env.NEXT_PUBLIC_AUTH_URL;
  assert.match(at, /^http:\/\/localhost:\d+\/api\/auth$/, "on localhost, where the copy's cookies go too");
  assert.match(furnished.sessions, /Better Auth’s, answered by the copy in place of its server elsewhere/);
  const member = furnished.cookiesFor(demoWho("member", journeys, demo.shapes)).find((c) => c.name === "better-auth.session_token");
  const admin = furnished.cookiesFor(demoWho("admin", journeys, demo.shapes)).find((c) => c.name === "better-auth.session_token");
  const ask = (cookie, more = {}) => fetch(`${at.replace("localhost", "127.0.0.1")}/get-session`, { ...more, headers: { ...(cookie ? { cookie: `${cookie.name}=${cookie.value}` } : {}), ...more.headers } });
  const said = await (await ask(member)).json();
  assert.equal(said.user.email, DEMO_EMAIL);
  assert.equal(said.user.role, "member");
  assert.ok(Date.parse(said.session.expiresAt) > Date.parse("2090-01-01"));
  assert.equal((await (await ask(admin)).json()).user.role, "admin", "each user's own");
  assert.equal(await (await ask(null)).json(), null, "a visitor has none");
  // The garden's browser asks from the copy's own address
  const preflight = await ask(null, { method: "OPTIONS", headers: { origin: "http://localhost:4100" } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "http://localhost:4100");
  assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");
  assert.equal((await ask(member, { headers: { origin: "https://elsewhere.example" } })).headers.get("access-control-allow-origin"), null, "only a page on this machine");
  const list = await (await fetch(`${at.replace("localhost", "127.0.0.1")}/organization/list`, { headers: { cookie: `${member.name}=${member.value}` } })).json();
  assert.equal(list.length, 1, "what the client asks of an organization on load");
});

test("a setting for the app's pages stays empty in a copy unless its settings check would refuse to start without it", async (t) => {
  const { dir, ctx, sources } = await appOf({
    "package.json": pkg({ "next-auth": "5", "@t3-oss/env-nextjs": "0" }),
    "env.ts": 'import { createEnv } from "@t3-oss/env-nextjs";\nimport { z } from "zod";\nexport const env = createEnv({\n  client: {\n    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z.string().min(1),\n    NEXT_PUBLIC_POSTHOG_KEY: z.string().optional(),\n    NEXT_PUBLIC_SITE_NAME: z.string().default("Shop"),\n  },\n  runtimeEnv: { NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY, NEXT_PUBLIC_POSTHOG_KEY: process.env.NEXT_PUBLIC_POSTHOG_KEY, NEXT_PUBLIC_SITE_NAME: process.env.NEXT_PUBLIC_SITE_NAME },\n});\n',
  });
  const furnished = await furnish({ dir, home: join(dir, ".."), url: "http://localhost:4000", framework: "next", ctx, sources, demo: await readDemo(ctx, sources), journeys: ["guest", "member"] });
  t.after(() => furnished.close());
  assert.equal(furnished.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY, "pk_test_vibegardendemo", "a publishable key, made up");
  assert.equal(furnished.env.NEXT_PUBLIC_POSTHOG_KEY, "", "one it may do without");
  assert.equal(furnished.env.NEXT_PUBLIC_SITE_NAME, "");
});
