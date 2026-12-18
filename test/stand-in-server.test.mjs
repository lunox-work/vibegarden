// Someone made up, signed in, for the garden's own requests alone: told
// apart in the app's dev server, answered for through the app's sign-in
// library or its own functions, and leaving nothing behind in its database
import assert from "node:assert/strict";
import { test } from "node:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFile, writeFile } from "node:fs/promises";
import { createServer, request as httpRequest } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createServer as createVite } from "vite";
import vibegarden from "../src/host/vite.mjs";
import { whose } from "../src/signin.mjs";
import { withNextStandIn } from "../src/init.mjs";
import { takePictures } from "../src/pictures.mjs";
import { scanRepository } from "../src/scan.mjs";
import { databaseWrap } from "../src/stand-in-db.mjs";
import { ownNamesIn, readOwn } from "../src/stand-in-own.mjs";
import { withServer } from "../src/demo/open.mjs";
import { readDemo } from "../src/demo/read.mjs";
import { planStandIn } from "../src/stand-in-plan.mjs";
import { STAND_IN_COOKIE, databaseIsLocal, runAs, standInServer } from "../src/stand-in-server.mjs";
import { withStandIn } from "../src/stand-in-transform.mjs";
import { standInWrap } from "../src/stand-in-wrap.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const STATE = Symbol.for("vibegarden.stand-in");
const client = { who: "client", fields: { persona: "client", role: "admin" } };
const wrapAs = (who, extra = {}) => standInWrap({ as: () => who, ...extra });
// One dev server's state for a test, gone with it
function state(t) { delete globalThis[STATE]; const s = standInServer("vite"); t.after(() => { delete globalThis[STATE]; }); return s; }

test("the line put before a library: only names it answers for, types left alone, lines where they were, and once", () => {
  const out = withStandIn('"use client";\nimport NextAuth, { getServerSession as get, type Session, AuthError } from "next-auth";\nimport { cookies } from "next/headers";\nimport type { User } from "@supabase/supabase-js";\nconst a = 1;\n');
  assert.match(out, /^"use client";\nimport __vg0, \{ ?getServerSession as __vg1, type Session, AuthError ?\} from "next-auth"; const NextAuth = \(globalThis/);
  assert.match(out, /, get = \(globalThis\[Symbol\.for\("vibegarden\.stand-in"\)\]\?\.wrap\("next-auth", "getServerSession", __vg1\) \?\? __vg1\);\nimport \{ cookies \}/);
  assert.match(out, /\nimport type \{ User \} from "@supabase\/supabase-js";\nconst a = 1;\n$/);
  assert.equal(withStandIn(out), null);
  assert.equal(withStandIn('import { useState } from "react";\n'), null);
  // One after another import on the same line is the app's too
  assert.match(withStandIn('import { redirect } from "next/navigation"; import { auth } from "@clerk/nextjs/server";\n'), /^import \{ redirect \} from "next\/navigation"; import \{ auth as __vg0 \} from "@clerk\/nextjs\/server"; const auth = /);
  assert.match(withStandIn('import { PrismaClient, Prisma } from "../generated/prisma/client";\n'), /import \{ PrismaClient as __vg0, Prisma \} from .*const PrismaClient = /);
  // An app's own functions, by their file; not one a server action exports
  const own = withStandIn("export const getSession = cache(async () => null);\nexport async function requireUser() {}\nexport function getUserById() {}\n", { key: "lib/s.ts" });
  assert.match(own, /^export let getSession = cache/);
  assert.match(own, /;getSession = .*wrap\("own:lib\/s\.ts#getSession"/);
  assert.match(own, /;requireUser = /);
  assert.doesNotMatch(own, /getUserById = /);
  assert.deepEqual(ownNamesIn('"use server";\nexport async function getSession() {}\n'), []);
});

test("a request is someone only with this run's key, from this machine, and the app never sees the cookie", async (t) => {
  const s = state(t), seen = [];
  const server = createServer((req, res) => runAs(s, req, () => { seen.push([s.as()?.who ?? null, s.dry(), req.headers.cookie ?? null, req.rawHeaders.join().includes(STAND_IN_COOKIE)]); res.end(); }));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const ask = (cookie) => new Promise((done) => httpRequest({ port: server.address().port, host: "127.0.0.1", headers: cookie ? { cookie } : {} }, (res) => res.resume().on("end", done)).end());
  const right = s.cookie({ as: client });
  await ask(`a=1; ${STAND_IN_COOKIE}=${right}; b=2`);
  await ask(`${STAND_IN_COOKIE}=${right}`);
  await ask(`${STAND_IN_COOKIE}=${"0".repeat(48)}.${right.split(".")[1]}`);
  await ask("a=1");
  assert.deepEqual(seen, [["client", true, "a=1; b=2", false], ["client", true, null, false], [null, false, null, false], [null, false, "a=1", false]]);
  let ran = null;
  runAs(s, { headers: { cookie: `${STAND_IN_COOKIE}=${right}` }, rawHeaders: [], socket: { remoteAddress: "192.168.1.9" } }, () => { ran = s.as(); });
  assert.equal(ran, null, "another machine's is nobody's");
});

test("each library answers for them, and is itself for everyone else", async () => {
  let who = client;
  const { wrap } = standInWrap({ as: () => who });
  // Auth.js 5, through the app's own session callback
  const made = { auth: async () => "real", handlers: { GET: async () => Response.json("real"), POST: 1 }, signIn: 1 };
  const next = wrap("next-auth", "default", () => made)({ callbacks: { session: ({ session, token }) => { session.user.kind = `k-${token.persona}`; return session; }, authorized: ({ auth }) => auth?.user.role === "nobody" }, pages: { signIn: "/in" } });
  const session = await next.auth();
  assert.deepEqual([session.user.persona, session.user.role, session.user.kind], ["client", "admin", "k-client"]);
  assert.equal((await (await next.handlers.GET(new Request("http://x/api/auth/session"))).json()).user.persona, "client");
  assert.match((await next.auth({ nextUrl: new URL("http://x/a"), headers: new Headers() })).headers.get("location"), /\/in$/, "the app's own rule still decides");
  assert.equal((await wrap("next-auth", "getServerSession", async () => null)({})).user.persona, "client");
  // Better Auth
  const better = wrap("better-auth", "betterAuth", () => ({ api: { getSession: async () => null, listUsers: async () => ["u"] }, handler: async () => new Response("real"), options: 1 }))({});
  assert.deepEqual([(await better.api.getSession({})).user.role, await better.api.listUsers(), better.options], ["admin", ["u"], 1]);
  // Clerk
  const clerk = await wrap("@clerk/nextjs/server", "auth", async () => ({ userId: null }))();
  assert.deepEqual([!!clerk.userId, clerk.sessionClaims.metadata.persona, clerk.has({ role: "org:admin" }), clerk.has({ role: "org:billing" })], [true, "client", true, false]);
  assert.equal(wrap("@clerk/nextjs", "SignedOut", () => "out")({}), null);
  who = null;
  assert.equal(await next.auth(), "real");
  assert.equal(await (await next.handlers.GET(new Request("http://x/api/auth/session"))).json(), "real");
  assert.equal(await better.api.getSession({}), null);
  assert.deepEqual(await wrap("@clerk/nextjs/server", "auth", async () => ({ userId: null }))(), { userId: null });
  assert.equal(wrap("unknown", "x", 5), 5);
});

test("Supabase: a row of their own and has_role answered, a save never sent, the rest asked as a visitor", async () => {
  const sent = [];
  const real = (url, key, options) => ({ auth: { getUser: async () => ({ data: { user: null } }) }, ask: options.global.fetch });
  let who = client;
  const make = () => standInWrap({ as: () => who }).wrap("@supabase/ssr", "createServerClient", real)("http://s", "anon", { global: { fetch: async (url, init) => { sent.push([init?.method ?? "GET", String(url), new Headers(init?.headers).get("authorization")]); return Response.json([]); } } });
  const db = make(), id = "00000000-0000-4000-8000-000000000000", headers = { apikey: "anon", authorization: "Bearer real" };
  const get = async (path, init = {}) => (await db.ask(`http://s/rest/v1/${path}`, { headers, ...init })).json();
  assert.equal((await db.auth.getUser()).data.user.app_metadata.persona, "client");
  assert.deepEqual(await get(`profiles?select=id,persona,team(name)&id=eq.${id}`), [{ id, persona: "client", team: null }]);
  assert.equal((await get(`profiles?select=*&user_id=eq.${id}`, { headers: { ...headers, accept: "application/vnd.pgrst.object+json" } })).role, "admin");
  assert.deepEqual(await get(`user_roles?select=role&user_id=eq.${id}&role=eq.billing`), []);
  assert.equal(await get("rpc/has_role", { method: "POST", body: JSON.stringify({ _user_id: id, _role: "admin" }) }), true);
  assert.equal(await get("rpc/has_role", { method: "POST", body: JSON.stringify({ _user_id: id, _role: "billing" }) }), false);
  assert.equal((await get("jobs", { method: "POST", body: '{"title":"A"}' }))[0].title, "A");
  assert.deepEqual(sent, []);
  await get("jobs?select=*");
  assert.deepEqual(sent, [["GET", "http://s/rest/v1/jobs?select=*", "Bearer anon"]]);
  who = null;
  await get("jobs", { method: "POST", body: "{}" });
  assert.deepEqual(sent.at(-1), ["POST", "http://s/rest/v1/jobs", "Bearer real"], "anyone else's goes as it is");
});

// A pg client that keeps what it is sent, one statement at a time
class FakeClient { constructor() { this.sent = []; } async query(q) { this.sent.push(typeof q === "string" ? q : q.text); await new Promise((r) => setTimeout(r, 1)); if (q === "bad") throw new Error("no"); return { rows: [q] }; } }

test("what a garden's request does to Postgres is rolled back; a person's own save on the same client never is", async () => {
  const people = new AsyncLocalStorage(), guarded = new Set(), garden = (f) => people.run({}, f);
  const wrap = databaseWrap({ dry: () => !!people.getStore(), guarded }), Client = wrap("pg", "Client", FakeClient), c = new Client();
  assert.ok(c instanceof FakeClient);
  await Promise.all([garden(() => c.query("insert 1")), garden(() => c.query("insert 2"))]);
  assert.deepEqual(c.sent.splice(0), ["BEGIN", "insert 1", "ROLLBACK", "BEGIN", "insert 2", "ROLLBACK"]);
  await garden(async () => { await c.query("BEGIN"); await c.query("insert 3"); await c.query("COMMIT"); });
  assert.deepEqual(c.sent.splice(0), ["BEGIN", "insert 3", "ROLLBACK"]);
  await garden(() => assert.rejects(c.query("bad"), /no/));
  assert.deepEqual(c.sent.splice(0), ["BEGIN", "bad", "ROLLBACK"]);
  await garden(() => new Promise((done, fail) => c.query("with a callback", (error, r) => (error ? fail(error) : done(r)))));
  assert.deepEqual(c.sent.splice(0), ["BEGIN", "with a callback", "ROLLBACK"]);
  await c.query("insert 4");
  assert.deepEqual(c.sent.splice(0), ["insert 4"]);
  // A transaction the garden's request left open ends before a person's begins
  await garden(() => c.query("BEGIN"));
  await c.query("insert 5");
  assert.deepEqual(c.sent.splice(0), ["BEGIN", "ROLLBACK", "insert 5"]);
  assert.deepEqual([...guarded], ["pg"]);
});

test("a client let go by the garden's request is handed to a person's as the person's", async () => {
  const people = new AsyncLocalStorage();
  // A pool of one, as pg's: whoever waits is called from the one letting go
  class Pool {
    client = new FakeClient(); busy = false; waiting = []; heard = [];
    on(_, f) { this.heard.push(f); f(this.client); }
    connect(cb) { const go = () => { this.busy = true; cb(null, this.client, () => { this.busy = false; this.waiting.shift()?.(); }); }; if (this.busy) this.waiting.push(go); else go(); }
    query(q) { return new Promise((done, fail) => this.connect((_, c, release) => c.query(q).then(done, fail).finally(release))); }
  }
  const pool = new (databaseWrap({ dry: () => !!people.getStore() })("pg", "Pool", Pool))();
  await Promise.all([people.run({}, () => pool.query("garden's")), pool.query("a person's"), people.run({}, () => pool.query("garden's")), pool.query("a person's")]);
  assert.deepEqual(pool.client.sent, ["BEGIN", "garden's", "ROLLBACK", "a person's", "BEGIN", "garden's", "ROLLBACK", "a person's"]);
});

test("Prisma: reads as they are, a write and the app's own transaction rolled back", async () => {
  const done = [];
  class Prisma {
    user = { findMany: async () => "read", create: async () => "outside" };
    async $transaction(work) { const tx = { user: { create: async (x) => { done.push(["create", x]); return x; } }, $queryRaw: async () => "raw" }; try { const r = await work(tx); done.push("commit"); return r; } catch (error) { done.push("rollback"); throw error; } }
  }
  let dry = true;
  const db = new (databaseWrap({ dry: () => dry })("@prisma/client", "PrismaClient", Prisma))();
  assert.equal(await db.user.findMany(), "read");
  assert.equal(await db.user.create("a"), "a");
  assert.equal(await db.$transaction((tx) => tx.user.create("b")), "b");
  assert.deepEqual(done, [["create", "a"], "rollback", ["create", "b"], "rollback"]);
  dry = false;
  assert.equal(await db.user.create("c"), "outside");
});

test("whether a database is on this machine, by its address alone", () => {
  assert.equal(databaseIsLocal({ A: "postgres://me:pw@localhost:5432/x", B: "https://example.com", C: "mongodb://127.0.0.1:27017,[::1]:27018/x" }), true);
  assert.equal(databaseIsLocal({ A: "mongodb+srv://me:pw@cluster.example.net/x" }), false);
  assert.equal(databaseIsLocal({ A: "postgres://me:p@localhost@db.example.com/x" }), false);
});

const OWN_APP = {
  "package.json": { name: "own", type: "module", dependencies: { vite: "6" } }, "tsconfig.json": { compilerOptions: { strict: true, module: "esnext", moduleResolution: "bundler", lib: ["dom", "esnext"], target: "esnext" } },
  "index.html": '<!doctype html><title>Own</title><body><main></main><script type="module" src="/src/main.ts"></script></body>\n',
  // Its own session, asked of a backend that isn't here
  "src/session.ts": `export type Session =
  | { status: "loading" } | { status: "anonymous" }
  | { status: "tenant"; user: { id: string; email: string; role: "admin" | "recruiter"; lastSeen: Date } }
  | { status: "affiliate"; user: { id: string; name: string; isAffiliate: boolean } };
export function useSession(): { session: Session; signOut: () => Promise<void> } { return { session: { status: "anonymous" }, signOut: async () => {} }; }
export function getUser(id: string) { return { id, email: "" }; }
`,
  "src/guards.ts": 'import { useSession } from "./session";\nexport const RequireTenant = () => { const { session } = useSession(); if (session.status !== "tenant") return navigate("/login"); };\nexport const RequireAffiliate = () => { const { session } = useSession(); if (session.status !== "affiliate") return navigate("/login"); };\nconst navigate = (to: string) => { location.replace(to); };\n',
  "src/main.ts": `import { useSession } from "./session";
import { RequireTenant } from "./guards";
const main = document.querySelector("main")!, { session, signOut } = useSession();
if (location.pathname === "/login") main.innerHTML = "<h1>Log in</h1><input type=password>";
else if (location.pathname === "/team") { RequireTenant(); if (session.status === "tenant") main.innerHTML = \`<h1>Team of \${session.user.email}</h1><p>\${session.user.role}, \${session.user.lastSeen.getFullYear()}, \${typeof signOut}</p>\`; }
else main.innerHTML = "<h1>Home</h1><a href=/team>Team</a>";
`,
};

test("an app with a sign-in of its own: each person from its types, in a real browser, and nobody's outside the garden", async (t) => {
  const root = await tempFolder(t, "own-app", OWN_APP), scan = await scanRepository(root);
  assert.deepEqual(scan.roles.map((r) => [r.name, r.fields]), [["guest", undefined], ["tenant", { status: "tenant" }], ["affiliate", { status: "affiliate" }]]);
  const own = await readOwn({ dir: root, files: ["src/session.ts"], people: { tenant: { status: "tenant" }, affiliate: { status: "affiliate" } } });
  assert.deepEqual(Object.keys(own), ["src/session.ts#useSession"], "not one that looks somebody up");
  const { tenant, affiliate } = own["src/session.ts#useSession"].values;
  assert.deepEqual([tenant.session.status, tenant.session.user.role, tenant.session.user.lastSeen, tenant.signOut], ["tenant", "admin", { $vibegarden: "date" }, { $vibegarden: "function" }]);
  assert.deepEqual([affiliate.session.user.name, affiliate.session.user.isAffiliate], ["Someone", true]);

  delete globalThis[STATE];
  t.after(() => { delete globalThis[STATE]; });
  const was = process.env.VIBEGARDEN_PICTURES;
  process.env.VIBEGARDEN_PICTURES = "0";
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_PICTURES; else process.env.VIBEGARDEN_PICTURES = was; });
  const vite = await createVite({ root, configFile: false, logLevel: "silent", server: { port: 0, host: "127.0.0.1" }, plugins: [vibegarden({ out: join(root, "..", "out-own"), bubble: false })] });
  t.after(() => vite.close());
  await vite.listen();
  const plan = await planStandIn({ scan, state: standInServer(null, { make: false }) });
  assert.deepEqual([plan.how, !!plan.server, plan.draws], ["the app's own useSession", true, false]);
  const baseUrl = `http://127.0.0.1:${vite.httpServer.address().port}`, seen = [];
  await takePictures({ baseUrl, out: await tempFolder(t, "own-shots"), demo: withServer(await readDemo(scan.ctx, scan.sources), plan), journeys: scan.roles.map((r) => r.name), routes: [{ path: "/team" }, { path: "/login" }, { path: "/" }], onPicture: (p) => seen.push([p.role, p.status, p.heading ?? p.reason ?? p.landed]),
    targets: [{ role: "guest", path: "/team", url: "/team" }, { role: "tenant", path: "/team", url: "/team", sketch: true, kept: true }, { role: "affiliate", path: "/team", url: "/team", sketch: true, kept: true }] });
  assert.deepEqual(seen.sort(), [["affiliate", "sketch", "Went to /login instead"], ["guest", "redirected", "/login"], ["tenant", "sketch", "Team of someone@example.test"]]);
});

// A server of the app's own, through Vite: pages made where no browser can
// answer for them
const SERVED_APP = {
  "package.json": { name: "served", type: "module", dependencies: { vite: "6", "@supabase/ssr": "1" } },
  "node_modules/@supabase/ssr/package.json": { name: "@supabase/ssr", version: "1.0.0", type: "module", exports: "./index.js" },
  "node_modules/@supabase/ssr/index.js": 'export const createServerClient = (url, key, { global } = {}) => { const ask = global?.fetch ?? fetch; return { auth: { getUser: async () => ({ data: { user: null } }) }, rest: async (path, init) => (await ask(`${url}/rest/v1/${path}`, { headers: { apikey: key }, ...init })).json() }; };\n',
  "src/server.js": `import { createServerClient } from "@supabase/ssr";
const page = (title, text = "") => \`<!doctype html><title>\${title}</title><body><main><h1>\${title}</h1><p>\${text}</p></main></body>\`;
export async function render(path) {
  if (path === "/login") return { html: page("Log in", "<input type=password>") };
  const db = createServerClient("http://127.0.0.1:9", "anon"), { data: { user } } = await db.auth.getUser();
  if (!user) return { to: "/login" };
  const [profile] = await db.rest(\`profiles?select=*&id=eq.\${user.id}\`);
  if (path === "/hiring") { if (profile.role !== "recruiter") return { to: "/board" }; await db.rest("visits", { method: "POST", body: "{}" }); }
  return { html: page(path === "/hiring" ? "Hiring" : "Board", \`As \${profile.role}\`) };
}
`,
  "src/types.ts": 'export type Role = "recruiter" | "candidate";\n', "src/rule.ts": 'export const rule = () => requireRole("recruiter");\n',
};

test("a page made on the app's server: drawn as each person, a save never sent, and a visitor sent on as ever", async (t) => {
  const root = await tempFolder(t, "served-app", SERVED_APP), scan = await scanRepository(root);
  assert.deepEqual(scan.roles.map((r) => r.name), ["guest", "recruiter", "candidate"]);
  delete globalThis[STATE];
  t.after(() => { delete globalThis[STATE]; });
  const server = { name: "app-server", configureServer: (s) => () => { s.middlewares.use(async (req, res, next) => { try { const { render } = await s.ssrLoadModule("/src/server.js"), said = await render(req.originalUrl.split("?")[0]); if (said.to) { res.statusCode = 302; res.setHeader("location", said.to); return res.end(); } res.setHeader("content-type", "text/html"); res.end(said.html); } catch (error) { next(error); } }); } };
  const vite = await createVite({ root, configFile: false, appType: "custom", logLevel: "silent", server: { port: 0, host: "127.0.0.1" }, plugins: [server, vibegarden({ out: join(root, "..", "out-served"), bubble: false })] });
  t.after(() => vite.close());
  await vite.listen();
  const plan = await planStandIn({ scan, state: standInServer(null, { make: false }) }), baseUrl = `http://127.0.0.1:${vite.httpServer.address().port}`, seen = [];
  const at = (role, path) => ({ role, path, url: path, sketch: role !== "guest", kept: true });
  await takePictures({ baseUrl, out: await tempFolder(t, "served-shots"), demo: withServer(await readDemo(scan.ctx, scan.sources), plan), journeys: scan.roles.map((r) => r.name), routes: ["/board", "/hiring", "/login"].map((path) => ({ path })), onPicture: (p) => seen.push([p.role, p.path, p.heading ?? p.reason ?? p.landed]), targets: [at("guest", "/hiring"), at("recruiter", "/hiring"), at("candidate", "/hiring"), at("candidate", "/board")] });
  assert.deepEqual(seen.sort(), [["candidate", "/board", "Board"], ["candidate", "/hiring", "Went to /board instead"], ["guest", "/hiring", "/login"], ["recruiter", "/hiring", "Hiring"]]);
  const visitor = await fetch(`${baseUrl}/board`, { redirect: "manual" });
  assert.deepEqual([visitor.status, visitor.headers.get("location")], [302, "/login"]);
});

test("whether an app's server can answer for a demo login, from how it signs people in and where its data is", async (t) => {
  const plan = async (deps, { env = {}, on = true } = {}) => {
    const scan = await scanRepository(await tempFolder(t, "plan", { "package.json": { dependencies: { next: "16", ...deps } }, "app/page.tsx": "export default () => null;\n", "a.ts": "await supabase.auth.getUser();\n" }));
    return planStandIn({ scan, state: on ? { env: () => env } : null });
  };
  const own = await plan({ "next-auth": "5", pg: "8" }, { env: { DATABASE_URL: "postgres://db.example.com/x" } });
  assert.deepEqual([!!own.server, own.undone, own.draws, own.how], [true, true, true, "Auth.js"]);
  const far = await plan({ "better-auth": "1", mongodb: "6" }, { env: { DB: "mongodb+srv://me:s3cret@c.example.net/x" } });
  assert.equal(far.server, null);
  assert.match(far.why, /MongoDB, on another machine/);
  assert.doesNotMatch(JSON.stringify(far), /s3cret|c\.example/);
  const near = await plan({ "better-auth": "1", mongodb: "6" }, { env: { DB: "mongodb://localhost/x" } });
  assert.deepEqual([!!near.server, near.undone], [true, false], "its functions aren't let through where a save would stay");
  const none = await plan({});
  assert.deepEqual([none.server, none.why], [null, "how the app's server knows who is signed in wasn't found in its code"]);
  assert.match((await plan({ "next-auth": "5" }, { on: false })).why, /isn't part of the app's dev server/);
});

test("a sign-in is kept for whoever the app says it is", async (t) => {
  const server = createServer((req, res) => { res.setHeader("content-type", "application/json"); res.end(req.url === "/api/auth/session" && /s=r/.test(req.headers.cookie ?? "") ? '{"user":{"email":"x","persona":"recruiter"}}' : "null"); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const app = `http://127.0.0.1:${server.address().port}`, roles = [{ name: "guest" }, { name: "client", fields: { persona: "client", role: "admin" } }, { name: "recruiter", fields: { persona: "recruiter", role: "admin" } }];
  assert.equal(await whose({ cookies: [{ name: "s", value: "r", domain: "127.0.0.1" }], origins: [] }, app, roles), "recruiter");
  assert.equal(await whose({ cookies: [{ name: "s", value: "other", domain: "127.0.0.1" }], origins: [] }, app, roles), null);
  const jwt = `eyJhbGciOiJub25lIn0.${Buffer.from('{"app_metadata":{"persona":"client"}}').toString("base64url")}.x`;
  assert.equal(await whose({ cookies: [], origins: [{ origin: app, localStorage: [{ name: "sb", value: JSON.stringify({ access_token: jwt }) }] }] }, app, roles), "client");
  assert.equal(await whose({ cookies: [{ name: "s", value: "r", domain: "127.0.0.1" }], origins: [] }, app, roles.slice(0, 2)), null, "with one kind of person there is nothing to tell");
});

test("next.config: wrapped in development alone, however it is exported, once; a build gets its own back", async () => {
  const run = /process\.env\.NODE_ENV === "development" \? async \(\.\.\.args\) => \(await import\("vibegarden\/next\/config"\)\)\.withVibegarden\(nextConfig\)\(\.\.\.args\) : nextConfig/;
  const named = withNextStandIn("const nextConfig = { a: 1 };\nexport default nextConfig;\n", "next.config.mjs");
  assert.match(named, run);
  assert.equal(withNextStandIn(named, "next.config.mjs"), named);
  assert.match(withNextStandIn("module.exports = withX({ a: 1 });\n", "next.config.js"), /^const nextConfig = withX\(\{ a: 1 \}\);\n\nmodule\.exports = process/);
  assert.equal(withNextStandIn("export const a = 1;\n", "next.config.mjs"), null);
  const { withVibegarden } = createRequire(import.meta.url)("../src/host/next-config.cjs"), config = { a: 1 };
  assert.equal(await withVibegarden(config)("phase-production-build", {}), config);
  assert.equal(await withVibegarden(() => config)("phase-production-server", {}), config);
});

test("a sign-in saved at 127.0.0.1 gets in when the app is opened at localhost, and a renewal is kept once", async (t) => {
  // Signed in by a cookie and a stored key, each kept for one name by a browser
  const server = createServer((req, res) => {
    res.setHeader("content-type", "text/html");
    if (req.url === "/login") return res.end("<h1>Log in</h1><input type=password>");
    if (!/sid=1/.test(req.headers.cookie ?? "")) { res.statusCode = 302; res.setHeader("location", "/login"); return res.end(); }
    res.end('<main><h1></h1><p>Signed in</p></main><script>const s = localStorage.getItem("session"); if (!s) location.replace("/login"); else { document.querySelector("h1").textContent = "Home of " + s; if (location.pathname === "/home") localStorage.setItem("session", "renewed"); }</script>');
  });
  await new Promise((done) => server.listen(0, done));
  t.after(() => server.close());
  const port = server.address().port, folder = await tempFolder(t, "names"), file = join(folder, "member.json");
  await writeFile(file, JSON.stringify({ cookies: [{ name: "sid", value: "1", domain: "127.0.0.1", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" }], origins: [{ origin: `http://127.0.0.1:${port}`, localStorage: [{ name: "session", value: "Mira" }] }] }));
  const seen = [];
  await takePictures({ baseUrl: `http://localhost:${port}`, out: await tempFolder(t, "names-shots"), sessions: { member: file }, routes: [{ path: "/home" }, { path: "/login" }], targets: [{ role: "member", path: "/home", url: "/home" }], onPicture: (p) => seen.push([p.status, p.heading ?? p.landed]) });
  assert.deepEqual(seen, [["captured", "Home of Mira"]]);
  const kept = JSON.parse(await readFile(file, "utf8"));
  assert.deepEqual(kept.origins.map((o) => [o.origin, o.localStorage[0].value]), [[`http://localhost:${port}`, "renewed"]]);
});

test("a garden beside an app whose server draws its pages says only the one inside its dev server could answer, where init can put it there", async () => {
  const scanOf = (deps) => ({ roles: [], ctx: { root: "/app", files: [], read: async (f) => (f === "package.json" ? JSON.stringify({ dependencies: deps }) : null) } });
  const next = await planStandIn({ scan: scanOf({ next: "15", "next-auth": "5" }) });
  assert.equal(next.server, null);
  assert.equal(next.inside, true);
  assert.match(next.why, /isn't part of the app's dev server/);
  assert.equal((await planStandIn({ scan: scanOf({ nuxt: "3" }) })).inside, false, "no dev server init can go in");
  assert.equal((await planStandIn({ scan: scanOf({ vite: "6", react: "18" }) })).inside, false, "pages drawn in the browser: nothing for a server to answer");
});
