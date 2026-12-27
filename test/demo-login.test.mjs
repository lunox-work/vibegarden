// A demo login built from an app's own code (src/demo/): the same account
// every time, with the fields, role and lists that app asks for, and what
// it may never do
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { demoFlag, demoText, topPlan, DEMO_ID, bossOf, demoPerson, demoRow, demoToken, demoWho, isDemo } from "../src/demo/account.mjs";
import { answerFor } from "../src/demo/answer.mjs";
import { DEMO_SECRET, authJsCookie, canCopy, devCommand, madeUp, serverOf, warmUp } from "../src/demo/copy.mjs";
import { keyKind, readDemo } from "../src/demo/read.mjs";
import { answerAppwrite, answerPocketBase, createConvex } from "../src/demo/services.mjs";
import { answerSupabase } from "../src/demo/supabase.mjs";
import { refusalOf, refusalsTo, waysOf, withServer, orderOf, rememberedOf } from "../src/demo/open.mjs";
import { COPY, COPY_INSIDE, PERSON_ALONE } from "../src/change-demo.mjs";
import { createGarden } from "../src/garden.mjs";
import { brokeOnRows, applyPictures, borrowAim, bossWanted, keptFrom, pictureKey, sketchKey, wantedCopies, wantedSketches } from "../src/pictures.mjs";
import { demoRoles, demoStopped, setDemo, stopDemo } from "../src/signin.mjs";
import { appContext, walk } from "../src/routes/files.mjs";
import { isSource } from "../src/source-files.mjs";
import { tempFolder } from "./fixtures/folder.mjs";
import { pageNodes } from "../src/pages.mjs";

async function demoOf(t, files, deps = {}) {
  const root = await tempFolder(t, "demo-login", { "package.json": { dependencies: { react: "18", ...deps }, devDependencies: { vite: "6" } }, ...files });
  const all = await walk(root);
  return readDemo(appContext(root, all), all.filter(isSource));
}
const journeys = ["guest", "member", "admin"];
const member = (demo) => demoWho("member", journeys, demo.shapes), admin = (demo) => demoWho("admin", journeys, demo.shapes);
const ask = (demo, who, method, url, headers = {}) => answerFor({ method, url: new URL(url, "http://localhost:5173"), headers }, { ...demo, reads: () => false, own: () => true }, who, { answer: () => null });

const SQL = `
create type public.app_role as enum ('admin', 'user');
create table public.profiles (
  id uuid primary key references auth.users(id),
  full_name text not null,
  plan text check (plan in ('free', 'pro')) default 'free',
  onboarding_completed boolean not null default false,
  is_banned boolean default false,
  trial_ends_at timestamptz,
  interests text[]
);
create table public.user_roles (id uuid primary key, user_id uuid references auth.users(id), role app_role not null default 'user');
`;

test("the same code gives the same account, down to the text of every answer", async (t) => {
  const files = { "supabase/migrations/1.sql": SQL, "src/a.ts": "export const x = (user) => user.teams.map((t) => t.name);\n" };
  const [a, b] = [await demoOf(t, files), await demoOf(t, files)];
  for (const who of [member, admin]) {
    assert.equal(JSON.stringify(demoPerson(who(a), a.shapes)), JSON.stringify(demoPerson(who(b), b.shapes)));
    assert.equal(JSON.stringify(a.seedsFor(who(a))), JSON.stringify(b.seedsFor(who(b))));
  }
  assert.equal(demoToken(member(a), a.shapes), demoToken(member(b), b.shapes));
});

test("a profile from the database's own schema: set up, not banned, not run out, and a role for each user", async (t) => {
  const demo = await demoOf(t, { "supabase/migrations/1.sql": SQL }, { "@supabase/supabase-js": "2" });
  const row = demoRow("profiles", member(demo), demo.shapes);
  assert.deepEqual([row.id, row.onboarding_completed, row.is_banned], [DEMO_ID, true, false]);
  assert.ok(["free", "pro"].includes(row.plan), "a value the column allows");
  assert.ok(Date.parse(row.trial_ends_at) > Date.now(), "an end is in the future");
  assert.equal(demoRow("user_roles", member(demo), demo.shapes).role, "user");
  assert.equal(demoRow("user_roles", admin(demo), demo.shapes).role, "admin");
});

test("what the code reads off a thing fills in what nothing declares", async (t) => {
  const demo = await demoOf(t, { "src/Home.jsx": `export function Home({ user }) {
    if (!user.interests.length) return <Navigate to="/welcome" />;
    return <p>{user.company.homeBase.city.toUpperCase()} {user.credits.toFixed(0)} {user.trialEndsAt.slice(0, 10)}</p>;
  }\n` });
  const person = demoPerson(member(demo), demo.shapes);
  assert.equal(typeof person.company.homeBase.city, "string");
  assert.equal(typeof person.credits, "number");
  assert.equal(person.interests.length, 1, "a list the app turns a person away without has one entry");
});

test("an answer is under the names the code reads it by: a schema, a hook, a component's child", async (t) => {
  const demo = await demoOf(t, {
    "src/api.ts": `import { z } from "zod";
const responseSchema = z.object({ accessToken: z.string().min(1), expiresIn: z.number().positive() });
export async function renew() { const response = await fetch("/api/auth/refresh", { method: "POST" }); return responseSchema.parse(await response.json()); }
export const getOrders = async () => (await fetch("/api/orders")).json();
`,
    "src/Other.ts": 'import { z } from "zod";\nconst responseSchema = z.object({ tariffs: z.array(z.string()) });\nexport const tariffs = () => request("/api/tariffs", responseSchema);\n',
    "src/Orders.tsx": `const { data: orders } = useQuery({ queryKey: ["o"], queryFn: getOrders });
export const open = orders?.workOrders.filter((w) => w.open), week = orders.totals.kg.toFixed(1);
export const Me = () => <Resource url="/api/resident">{(resident) => <p>{resident.unit.building.name}</p>}</Resource>;
`,
  });
  assert.deepEqual(Object.keys(demo.lists.get("/api/auth/refresh").keys), ["accessToken", "expiresIn"]);
  assert.deepEqual(Object.keys(demo.lists.get("/api/tariffs").keys), ["tariffs"], "each file's own schema of that name");
  const orders = ask(demo, member(demo), "GET", "/api/orders").empty.body;
  assert.deepEqual([orders.workOrders, orders.totals.kg], [[], 0]);
  assert.equal(typeof ask(demo, member(demo), "GET", "/api/resident").empty.body.unit.building.name, "string");
});

test("a member gets no role that runs things; whoever does is named as the app names them", async (t) => {
  const roles = (text) => demoOf(t, { "src/guard.tsx": text });
  const staff = await roles('export const ok = (me) => me.role === "coordinator" || me.role === "volunteer";\n');
  assert.equal(demoPerson(member(staff), staff.shapes).role, "volunteer");
  assert.equal(bossOf(staff.shapes), "coordinator");
  const boss = demoWho("coordinator", ["guest", "member", "coordinator"], staff.shapes);
  assert.deepEqual([boss.role, boss.admin], ["coordinator", true]);
  assert.equal(bossOf((await roles('export const ok = (me) => me.role === "owner" || me.role === "viewer";\n')).shapes), "admin");
  assert.equal(bossOf((await roles("export const ok = (me) => me.isAdmin;\n")).shapes), "admin");
  assert.equal(bossOf((await roles("export const name = (me) => me.name;\n")).shapes), null, "an app that tells nobody apart");
});

// Seen on a real app: it asks for the person's row in nutris, then in
// pacientes, and a row in the first made every patient a nutritionist
test("a table for each kind of person: a demo login has a row in its own kind's, and none in another's or the admins'", async (t) => {
  const demo = await demoOf(t, { "supabase/migrations/1.sql": "create table public.nutris (id uuid primary key references auth.users(id), nome text);\ncreate table public.pacientes (id uuid primary key references auth.users(id), nutri_id uuid references public.nutris(id), nome text);\ncreate table public.admins (id uuid primary key);\n" }, { "@supabase/supabase-js": "2" });
  const journeys = ["guest", "member", "nutri", "paciente"];
  const has = (table, journey, among = journeys) => answerSupabase({ method: "GET", url: new URL(`https://a.supabase.co/rest/v1/${table}?select=*&id=eq.${DEMO_ID}`), headers: {} }, demoWho(journey, among, demo.shapes), demo.shapes).body.length;
  assert.deepEqual([has("nutris", "paciente"), has("pacientes", "paciente")], [0, 1]);
  assert.deepEqual([has("nutris", "nutri"), has("pacientes", "nutri")], [1, 0]);
  assert.deepEqual([has("nutris", "member"), has("admins", "member")], [1, 0], "a member with no table of its own is somebody, never an admin");
  assert.equal(has("admins", "admin", ["guest", "member", "admin"]), 1);
});

const ORDERS = `${SQL}
create type public.order_status as enum ('paid', 'pending', 'refunded');
create table public.orders (id uuid primary key, user_id uuid references auth.users(id), title text not null, total numeric not null, status order_status not null default 'pending', created_at timestamptz default now());
create table public.order_items (id bigint primary key, order_id uuid references public.orders(id), name text, quantity integer);
create table public.user_bans (id uuid primary key, user_id uuid references auth.users(id), reason text);
`;
test("sample rows: a list has three, the same each time, that keep to what was asked; and none where a row would let someone in or keep them out", async (t) => {
  const demo = await demoOf(t, { "supabase/migrations/1.sql": ORDERS }, { "@supabase/supabase-js": "2" }), who = { ...member(demo), samples: true };
  const read = (path, as = who) => { const got = answerSupabase({ method: "GET", url: new URL(`https://a.supabase.co/rest/v1/${path}`), headers: {} }, as, demo.shapes); return got.empty ?? got; };
  const all = read("orders?select=*");
  assert.equal(all.body.length, 3);
  assert.equal(all.samples, true, "said to be samples");
  assert.deepEqual(read("orders?select=*"), all, "the same each time");
  assert.equal(new Set(all.body.map((r) => r.id)).size, 3, "each a record of its own");
  assert.ok(all.body.every((r) => isDemo(r.id)), "and known for a made-up one");
  assert.deepEqual(all.body.map((r) => r.title), ["Sample order 1", "Sample order 2", "Sample order 3"]);
  assert.deepEqual(new Set(all.body.map((r) => r.status)), new Set(["paid", "pending", "refunded"]), "each state the app has");
  assert.ok(all.body.every((r) => r.total > 0));
  // Asked for some of them
  assert.deepEqual(read("orders?select=*&status=eq.pending").body.map((r) => r.status), ["pending", "pending", "pending"]);
  assert.equal(read("orders?select=*&status=neq.paid").body.every((r) => r.status !== "paid"), true);
  assert.equal(read("orders?select=*&limit=1").body.length, 1);
  assert.deepEqual(read("orders?select=*&offset=3&limit=3").body, [], "a second page is empty, so a list that loads more ends");
  assert.deepEqual(read("orders?select=*&created_at=gt.2030-01-01").body, []);
  assert.equal(read(`orders?select=*&user_id=eq.${DEMO_ID}`).body.length, 3, "their own");
  assert.ok(read("orders?select=id,order_items(name,quantity)").body.every((r) => r.order_items.length && r.order_items[0].name), "with what stands under each");
  assert.ok(read("orders?select=id,order_items(order_id)").body.every((r) => r.order_items.every((i) => i.order_id === r.id)), "and belongs to it");
  assert.deepEqual(read(`orders?select=title,status&id=eq.${all.body[1].id}`).body, [{ title: all.body[1].title, status: all.body[1].status }], "a card's own page says what the card did");
  // One row there would say who they are or shut them out
  for (const table of ["user_roles", `user_roles?user_id=eq.${DEMO_ID}&role=eq.admin`, "user_bans", `user_bans?user_id=eq.${DEMO_ID}`]) assert.deepEqual(read(table).body, [], table);
  assert.deepEqual(read("nothing_declares_this?select=*").body, []);
  assert.deepEqual(read("orders?select=*", member(demo)).body, [], "only in the way that has them");
});

test("a page that breaks on a sample row gives up its own rows alone, and last time's way without them doesn't stand in the way", () => {
  const all = waysOf({ uses: { supabase: true }, samples: true }), way = (name) => all.find((w) => w.name === name);
  const names = (tally) => orderOf(tally.map(([name, good]) => ({ way: way(name), good })), all).map((w) => w.name);
  assert.deepEqual(names([["samples", 2], ["samples inside", 2], ["answers", 3]]), ["samples", "samples inside", "answers"]);
  assert.deepEqual(names([["samples", 0], ["samples inside", 0.1], ["answers", 2], ["inside", 3]]), ["inside", "answers", "samples inside"], "one that opened nothing isn't first");
  assert.equal(rememberedOf("answers", all), null, "looked for again");
  assert.equal(rememberedOf("samples inside", all), "samples inside");
  assert.equal(rememberedOf("answers", waysOf({})), "answers", "where there are no samples to have");
});

test("nothing is saved, and the app's own answer to a visitor comes first", async (t) => {
  const demo = await demoOf(t, { "src/x.ts": "export {};\n" }), who = member(demo);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) assert.deepEqual(ask(demo, who, method, "/api/orders"), { drop: true });
  const read = ask(demo, who, "GET", "/api/orders");
  assert.equal(read.forward, true);
  assert.equal(read.only(200), false, "what the server gives a visitor stands");
  assert.equal(read.only(401), true);
  for (const path of ["/rest/v1/orders", "/rest/v1/profiles"]) assert.equal(answerSupabase({ method: "POST", url: new URL(`https://a.supabase.co${path}`), headers: {}, body: {} }, who, demo.shapes).forward, undefined, "a write is never sent on");
  assert.deepEqual(answerPocketBase({ method: "DELETE", url: new URL("https://a.pockethost.io/api/collections/users/records/1") }, who, demo.shapes), { drop: true });
  assert.deepEqual(answerAppwrite({ method: "POST", url: new URL("https://cloud.appwrite.io/v1/databases/d/collections/c/documents") }, who, demo.shapes, {}), { drop: true });
});

test("Convex: its socket is answered, and a save is refused", async (t) => {
  const demo = await demoOf(t, { "convex/schema.ts": 'export default defineSchema({ users: defineTable({ name: v.string(), standing: v.union(v.literal("new"), v.literal("trusted")) }), tools: defineTable({ title: v.string() }) });\n' }, { convex: "1" });
  const socket = createConvex(member(demo), demo.shapes);
  const [said] = socket({ type: "ModifyQuerySet", newVersion: 1, modifications: [{ type: "Add", queryId: 1, udfPath: "users:current" }, { type: "Add", queryId: 2, udfPath: "tools:list" }] });
  assert.equal(said.modifications[0].value._id, DEMO_ID);
  assert.deepEqual(said.modifications[1].value, []);
  assert.equal(socket({ type: "Mutation", requestId: 3 })[0].success, false);
});

test("the keys an app keeps a sign-in under, and the ones that have nothing to do with it", () => {
  assert.deepEqual(["auth_token", "currentUser", "isLoggedIn", "userRole", "refreshToken"].map((k) => keyKind(k, k === "currentUser")), ["token", "person", "true", "role", "refresh"]);
  for (const key of ["theme", "cart", "csrf_token", "fcmToken", "locale"]) assert.equal(keyKind(key), null);
});

test("a copy of the app is given nothing of the person's: every setting made up, its sessions signed with a key of ours", () => {
  const at = { answers: "http://127.0.0.1:4000", url: "http://127.0.0.1:4001" };
  for (const name of ["DATABASE_URL", "AUTH_SECRET", "STRIPE_SECRET_KEY", "OPENAI_API_KEY", "RESEND_API_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) assert.ok(madeUp(name, at), name);
  assert.equal(madeUp("NEXT_PUBLIC_SUPABASE_URL", at), at.answers);
  assert.equal(madeUp("NEXT_PUBLIC_LOGGING_LEVEL", at), "info", "a level from a list a settings check takes");
  assert.match(madeUp("DATABASE_URL", at), /127\.0\.0\.1:9\b/, "a database nothing listens at");
  assert.ok(authJsCookie({ sub: DEMO_ID }, 5).value ?? authJsCookie({ sub: DEMO_ID }, 5));
  assert.match(DEMO_SECRET, /^vibegarden-demo/);
  assert.equal(serverOf({ scripts: { dev: "next dev --turbo" } }).framework, "next");
  assert.equal(canCopy({ scripts: { dev: "next dev" }, dependencies: { next: "15", "@supabase/ssr": "0" } }), true);
  assert.equal(canCopy({ scripts: { dev: "next dev" }, dependencies: { next: "15", "better-auth": "1", mongoose: "8" } }), false, "a session kept in a database the copy can't have can't be made up");
  assert.equal(canCopy({ scripts: { dev: "next dev" }, dependencies: { next: "15", "better-auth": "1" } }), true, "Better Auth with no database: its server is elsewhere, and the copy answers for it");
  assert.equal(canCopy({ scripts: { dev: "next dev" }, dependencies: { next: "15", "better-auth": "1", "drizzle-orm": "0.45", postgres: "3" } }), true, "one kept in a database the copy has its own of");
  assert.equal(canCopy({ scripts: { dev: "vite" }, dependencies: { "@supabase/supabase-js": "2" } }), false, "a browser-only app needs none");
});

test("starting a copy: the port is the tool's own option only where the dev script runs it itself, and Next is warmed first", async (t) => {
  // The tool itself: its own option, wherever the script's own port was
  assert.deepEqual(devCommand({ scripts: { dev: "next dev --port 4002" }, dependencies: { next: "15" } }, 7).args, ["dev", "--hostname", "localhost", "--port", "7"]);
  assert.deepEqual(devCommand({ scripts: { dev: "vite" } }, 4000).args, ["--host", "127.0.0.1", "--port", "4000", "--strictPort"]);
  // A script that runs something else is run as it is: the port is PORT alone
  for (const dev of ["run-p db-server:file dev:*", "cross-env NODE_ENV=development node index.ts", "concurrently \"vite\" \"node server\""]) {
    const how = devCommand({ scripts: { dev } }, 9);
    assert.equal(how.bin, null, dev);
    assert.deepEqual(how.args, [], `nothing added to ${dev}`);
  }
  assert.equal(devCommand({ scripts: {} }, 1), null);
  // The home page asked for once, redirects followed on the app's own address alone
  const asked = [];
  const server = createServer((req, res) => {
    asked.push(req.url);
    if (req.url === "/") { res.writeHead(307, { location: "/en" }); res.end(); return; }
    if (req.url === "/en") { res.writeHead(302, { location: "https://elsewhere.example/" }); res.end(); return; }
    res.end("ok");
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const warm = await warmUp(`http://127.0.0.1:${server.address().port}/`);
  assert.deepEqual(asked, ["/", "/en"], "never another host");
  assert.equal(warm.status, 302);
  assert.ok(warm.ms >= 0);
  assert.deepEqual(await warmUp("http://127.0.0.1:9/", { ms: 2000 }).then((w) => w.status), null, "nothing listening: no throw");
});

test("whoever runs things joins the tree once a demo login is turned away from pages, and only then", () => {
  const graph = { roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }], nodes: ["/home", "/team", "/setup"].map((path) => ({ type: "page", role: "member", path })) };
  const pictures = (rows) => new Map(rows.map((p) => [sketchKey("member", p.path), { role: "member", status: "sketch", ...p }]));
  const home = { path: "/home", screenshot: "shots/sketch-a.jpg" };
  assert.equal(bossWanted(graph, pictures([home, { path: "/team", away: true, landed: "/home" }]), "admin"), "admin");
  assert.equal(bossWanted(graph, pictures([home, { path: "/team", away: true }]), "manager"), "manager", "a screen that says no, at the page's own address");
  assert.equal(bossWanted(graph, pictures([home, { path: "/team", away: true, landed: "/login" }]), "admin"), null, "sent to sign in");
  assert.equal(bossWanted(graph, pictures([{ path: "/team", away: true, landed: "/home" }]), "admin"), null, "a login that opened nothing");
  assert.equal(bossWanted(graph, pictures([home, { path: "/team", away: true, landed: "/home" }]), null), null, "an app that names nobody");
  // Two kinds of user, each with a page of their own: neither says there is a boss
  const two = { roles: ["guest", "recruiter", "client"].map((name) => ({ name, kind: "account" })), nodes: ["recruiter", "client"].flatMap((role) => ["/home", "/jobs"].map((path) => ({ type: "page", role, path }))) };
  const away = { role: "client", path: "/jobs", status: "sketch", away: true, landed: "/home" }, in_ = (role, path) => ({ role, path, status: "sketch", screenshot: "s.jpg" });
  const of = (...entries) => new Map(entries.map((p) => [p.status === "sketch" ? sketchKey(p.role, p.path) : pictureKey(p.role, p.path), p]));
  assert.equal(bossWanted(two, of(in_("client", "/home"), away), "admin"), null, "the recruiter hasn't been to it yet");
  assert.equal(bossWanted(two, of(in_("client", "/home"), away, { role: "recruiter", path: "/jobs", status: "captured", screenshot: "r.jpg" }), "admin"), null, "opened for real by the recruiter");
  assert.equal(bossWanted(two, of(in_("client", "/home"), away, { ...away, role: "recruiter" }), "admin"), "admin", "nobody's here");
});

test("made-up ids are known again wherever they turn up", () => {
  assert.ok(isDemo(`/api/users/${DEMO_ID}`));
  assert.equal(isDemo("/api/users/42"), false);
});

// Member's pages as the browser's answers left them: two opened, one the
// app's server kept shut, one the app itself sent them from
test("where the browser's answers open some pages, a copy of the app is offered for those its server kept shut, and takes those alone", () => {
  const at = "2026-01-01T00:00:00.000Z", paths = ["/home", "/clients", "/projects", "/staff"];
  const graph = () => ({ roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }], nodes: [...paths, "/login"].flatMap((path) => ["guest", "member"].map((role) => ({ type: "page", role, path, label: path, status: "source-only", evidence: [] }))) });
  const shown = (path, more) => [sketchKey("member", path), { role: "member", path, status: "sketch", at, url: `http://localhost:1${path}`, screenshot: `shots/sketch${path.slice(1)}.jpg`, ...more }];
  const pictures = new Map([
    ...paths.map((path) => [pictureKey("guest", path), { role: "guest", path, status: "redirected", landed: "/login", signin: true, at }]),
    shown("/home"), shown("/clients"),
    shown("/projects", { screenshot: undefined, away: true, reason: "Said this user may not open it" }),
    shown("/staff", { screenshot: undefined, away: true, landed: "/home", reason: "Went to /home instead" }),
  ]);
  const grown = (more = {}) => applyPictures(graph(), pictures, { saved: new Set(), demos: new Set(["member"]), copies: true, ...more }), member = (g) => g.roles[1];
  const pages = (list) => list.map((t) => t.path).sort();

  let g = grown();
  assert.equal(member(g).demo.state, "ready");
  assert.equal(member(g).demo.more, 1, "not the one the app sent them from");
  assert.deepEqual(wantedCopies(g, pictures, new Set(["member"])), [], "only once asked for");
  assert.equal(member(grown({ copies: false })).demo.more, undefined, "an app with no server of its own to ask");

  const more = new Set(["member"]);
  g = grown({ more });
  assert.equal(member(g).demo.opening, true);
  assert.deepEqual(pages(wantedCopies(g, pictures, new Set(["member"]), { more })), ["/projects"]);

  // Opened from the copy: nothing left to offer, the others as they were
  pictures.set(...shown("/projects", { copy: true }));
  g = grown({ more });
  assert.deepEqual([member(g).demo.state, member(g).demo.more, member(g).demo.copy], ["ready", undefined, undefined]);
  assert.deepEqual(wantedCopies(g, pictures, new Set(["member"]), { more }), []);
  assert.ok(!pages(wantedSketches(g, pictures)).includes("/projects"), "not taken again without the copy");
  // The copy has sample rows since: once more, whichever way it opens then
  assert.deepEqual(pages(wantedCopies(g, pictures, new Set(["member"]), { more, rows: true })), ["/projects"]);
  for (const mark of ["samples", "bare"]) {
    pictures.set(...shown("/projects", { copy: true, [mark]: true }));
    assert.deepEqual(wantedCopies(grown({ more }), pictures, new Set(["member"]), { more, rows: true }), [], mark);
  }
  // Its code changed: the copy's page is the copy's again
  pageNodes(g).find((n) => n.path === "/projects").lastChange = { at: "2026-02-01T00:00:00.000Z" };
  assert.deepEqual(pages(wantedCopies(g, pictures, new Set(["member"]), { more })), ["/projects"]);

  // Not opened there either: said so, and not offered again
  pictures.set(...shown("/projects", { copy: true, screenshot: undefined, reason: "Sign-in gate" }));
  assert.equal(member(grown({ more })).demo.more, undefined);
});

test("the choice of a demo login, and of a copy for the rest, is kept beside the sign-ins", async (t) => {
  const sessions = process.env.VIBEGARDEN_SESSIONS, repo = await tempFolder(t, "demo-choice");
  process.env.VIBEGARDEN_SESSIONS = repo;
  t.after(() => { if (sessions === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = sessions; });
  await setDemo(repo, "member", true);
  await setDemo(repo, "admin", true, { more: true });
  assert.deepEqual([await demoRoles(repo), await demoRoles(repo, { more: true })], [["admin", "member"], ["admin"]]);
  await setDemo(repo, "admin", false);
  assert.deepEqual([await demoRoles(repo), await demoRoles(repo, { more: true })], [["member"], []]);
});

test("a demo login that opened a page is used with no click, until the person stops using it", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const graph = () => ({ roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }], nodes: ["/home", "/login"].flatMap((path) => ["guest", "member"].map((role) => ({ type: "page", role, path, label: path, status: "source-only", evidence: [] }))) });
  const visitor = [pictureKey("guest", "/home"), { role: "guest", path: "/home", status: "redirected", landed: "/login", signin: true, at }];
  const shown = (more) => new Map([visitor, [sketchKey("member", "/home"), { role: "member", path: "/home", status: "sketch", at, url: "http://localhost:1/home", screenshot: "shots/home.jpg", ...more }]]);
  const member = (pictures, more = {}) => applyPictures(graph(), pictures, { saved: new Set(), demos: new Set(), ...more }).roles[1];

  const on = member(shown());
  assert.deepEqual([on.signin, on.demo.state, on.demo.auto], ["demo", "ready", true]);
  assert.equal(member(shown(), { demos: new Set(["member"]) }).demo.auto, undefined, "chosen, not by default");
  const off = member(shown(), { stopped: new Set(["member"]) });
  assert.deepEqual([off.signin, off.demo.state, off.demo.auto], ["none", "ready", undefined], "stopped: offered again, not used");
  assert.equal(member(new Map([visitor])).signin, "none", "not before it opened a page");
  assert.equal(member(shown({ screenshot: undefined, reason: "Sign-in gate" }), { copies: true }).demo.state, "copy", "a copy only when asked for");
  assert.equal(member(shown(), { saved: new Set(["member"]) }).signin, "ok", "a sign-in that gets in comes first");
});

test("a demo login whose lane stopped is stuck, with why: never a copy still being made, or a try still under way", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const graph = () => ({ roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }], nodes: ["/home", "/login"].flatMap((path) => ["guest", "member"].map((role) => ({ type: "page", role, path, label: path, status: "source-only", evidence: [] }))) });
  const visitor = [pictureKey("guest", "/home"), { role: "guest", path: "/home", status: "redirected", landed: "/login", signin: true, at }];
  const kept = new Map([visitor, [sketchKey("member", "/home"), { role: "member", path: "/home", status: "sketch", at, url: "http://localhost:1/home", reason: "Sign-in gate" }]]);
  const member = (pictures, more = {}) => applyPictures(graph(), pictures, { saved: new Set(), demos: new Set(["member"]), copies: true, ...more }).roles[1].demo;
  assert.equal(member(kept).state, "making", "asked for, and its lane still to run");
  // Its copy's lane failed on every try (a cookie the browser refused), so
  // nothing will run there until the person asks again
  const why = "browserContext.addCookies: Protocol error (Storage.setCookies): Invalid cookie fields";
  assert.deepEqual(member(kept, { halted: new Map([["member", why]]) }), { state: "stuck", opened: 0, of: 1, why: "Sign-in gate" }, "where its pages were sent, as any stuck one");
  assert.equal(member(new Map([visitor]), { halted: new Map([["member", why]]) }).state, "stuck", "nothing tried, and nothing will be: not trying for ever");
  assert.equal(member(new Map([visitor]), { halted: new Map([["member", why]]) }).why, why, "with no page tried, why its lane stopped");
  assert.equal(member(kept, { demos: new Set(), halted: new Map([["member", null]]) }).state, "stuck", "not offered a copy that would never run");
});

// An app whose sign-in pages are /sign-in and /sign-in-2, and where no page
// stops a visitor: Visitor opened every page, and the pictures of the sign-in
// pages, taken before /sign-in-2 was known for one, still say they ask.
// Spec: docs/specs/2026-12-20-no-false-signin-design.md
const quietApp = (more = [], extra = []) => {
  const at = "2026-01-01T00:00:00.000Z", paths = ["/", "/tasks", "/settings", "/sign-in", "/sign-in-2", "/otp", "/admin", ...extra];
  const graph = () => ({ roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }, { name: "admin", kind: "account" }], nodes: paths.flatMap((path) => ["guest", "member", "admin"].map((role) => ({ type: "page", role, path, label: path, status: "source-only", evidence: [], ...(path === "/admin" && role !== "admin" ? { not: { by: "code", for: ["admin"] } } : {}) }))) });
  const seen = (path, p = {}) => [pictureKey("guest", path), { role: "guest", path, status: "captured", at, url: `http://localhost:1${path}`, screenshot: `shots${path}.jpg`, ...p }];
  const pictures = new Map([seen("/"), seen("/tasks"), seen("/settings"), seen("/sign-in", { asks: true, screen: "s" }), seen("/sign-in-2", { asks: true, screen: "s" }), seen("/otp"), ...more]);
  const grown = (opts = {}) => applyPictures(graph(), pictures, { saved: new Set(), demos: new Set(), likeVisitor: new Set(["member", "admin"]), ...opts });
  return { pictures, grown, seen, at };
};
const roleIn = (g, name) => g.roles.find((r) => r.name === name);

test("a sign-in page is never what a sign-in is judged by: not /sign-in-2, not an old picture that says it asks", () => {
  const { pictures, grown } = quietApp();
  const g = grown({ likeVisitor: null });
  const member = roleIn(g, "member");
  assert.equal(member.signin, "none", "without the rule, as before");
  assert.equal(member.demo.of, 0, "the demo login has no page to be judged by: the sign-in pages are pages");
  assert.deepEqual(wantedSketches(g, pictures).filter((t) => t.role === "member" && t.kept).map((t) => t.path), [], "no page a visitor can't open");
  assert.equal(borrowAim(g, pictures), null, "this browser's sign-in has nothing to be judged by");
  assert.deepEqual(keptFrom(pictures), []);
});

test("a user that comes only from a name is the same as Visitor while no page asks for a sign-in, and needs one once a page does", () => {
  const { pictures, grown, at } = quietApp();
  let g = grown();
  const member = roleIn(g, "member");
  assert.deepEqual([member.signin, member.state, member.label], ["visitor", "Same as Visitor", "Member · Same as Visitor"]);
  assert.equal(member.demo, undefined, "no demo login is tried for it");
  assert.deepEqual(wantedSketches(g, pictures).filter((t) => t.role === "member"), [], "nothing sketched");
  assert.equal(borrowAim(g, pictures), null, "nor this browser's sign-in taken");
  assert.ok(pageNodes(g).filter((n) => n.views.member).every((n) => n.views.member.status === "source-only" && !n.views.member.evidence?.some((e) => e.kind === "browser")), "none of its pages is drawn as opened");
  assert.equal(roleIn(g, "admin").signin, "none", "an area's account: Visitor never opens its pages");
  assert.equal(roleIn(grown({ likeVisitor: new Set(["admin"]) }), "member").signin, "none", "one the settings or code that checks roles name");
  // A page Visitor will try again by itself isn't known yet
  pictures.set(pictureKey("guest", "/tasks"), { role: "guest", path: "/tasks", status: "failed", retry: true, reason: "timeout", at });
  assert.equal(roleIn(grown(), "member").signin, "none");
  pictures.set(pictureKey("guest", "/tasks"), { role: "guest", path: "/tasks", status: "captured", at, screenshot: "shots/tasks.jpg" });
  assert.equal(roleIn(grown(), "member").signin, "visitor");
  // A page stops a visitor: the ask comes back, with what it is judged by
  pictures.set(pictureKey("guest", "/settings"), { role: "guest", path: "/settings", status: "redirected", landed: "/sign-in", signin: true, at });
  g = grown();
  assert.equal(roleIn(g, "member").signin, "none");
  assert.deepEqual(borrowAim(g, pictures)?.paths, ["/settings"]);
  // A page that asks for a sign-in in its place does too
  pictures.set(pictureKey("guest", "/settings"), { role: "guest", path: "/settings", status: "captured", at, screenshot: "shots/s.jpg", asks: true, screen: "s" });
  assert.equal(roleIn(grown(), "member").signin, "none");
});

test("stopping a demo login is kept, and choosing one again clears it", async (t) => {
  const sessions = process.env.VIBEGARDEN_SESSIONS, repo = await tempFolder(t, "demo-stopped");
  process.env.VIBEGARDEN_SESSIONS = repo;
  t.after(() => { if (sessions === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = sessions; });
  await setDemo(repo, "member", true);
  await stopDemo(repo, "member");
  assert.deepEqual([await demoRoles(repo), await demoStopped(repo)], [[], ["member"]]);
  await setDemo(repo, "member", true);
  assert.deepEqual([await demoRoles(repo), await demoStopped(repo)], [["member"], []]);
});

test("a list the app turns a person away without is filled on the record of theirs it is in, and a flag for starting up stays off", async (t) => {
  const demo = await demoOf(t, {
    "src/types.ts": "export interface Database { public: { Tables: { user_preferences: { Row: { user_id: string; setup_completed_at: string | null; goals: string[]; diets: string[] } } } } }",
    "src/Kitchen.tsx": "export function Kitchen({ preferences }) { const done = preferences?.setup_completed_at && preferences.goals.length > 0; return done ? preferences.diets.map((d) => d) : null; }",
  });
  const row = demoRow("user_preferences", member(demo), demo.shapes);
  assert.equal(row.goals.length, 1);
  assert.deepEqual(row.diets, [], "one the app only lists stays empty");
  for (const flag of ["booting", "isHydrating", "checkingSession"]) assert.equal(demoFlag(flag, { ...member(demo), fuller: true }), false, flag);
});

test("the plan a demo login is on is the app's own with the most in it", () => {
  assert.equal(topPlan(["Basic", "Plus", "Studio"]), "Studio", "names of the app's own: the last it lists");
  assert.equal(topPlan(["enterprise", "free", "pro"]), "enterprise", "usual names, in any order");
  assert.equal(topPlan(["free", "pro"]), "pro");
  assert.equal(topPlan(["starter", "growth", "fleet"]), "fleet");
});

test("a no said with the app's own names for those who run things is a no", () => {
  const no = refusalOf(["producer", "front_desk"]);
  for (const said of ["Producers only. Sponsor deals are only visible to producers.", "Ask your producer for access.", "Front desk only", "This is for front desks only"]) assert.match(said, no);
  for (const said of ["Our producers are listed here", "Only 3 spots left", "Producer: Sam"]) assert.doesNotMatch(said, no);
  assert.equal(refusalOf([]), null);
});

test("a status is the thing's own, not how far the app has got, and a list kept in a constant is read", async (t) => {
  const demo = await demoOf(t, {
    "src/guard.js": 'import { ACTIVE } from "./statuses";\nexport function Guard({ auth, currentUser }) {\n  if (auth.status === "checking") return null;\n  if (auth.status !== "authenticated") return "login";\n  return ACTIVE.includes(currentUser.subscription.status) ? "in" : "billing";\n}\n',
    "src/statuses.js": 'export const ACTIVE = ["trialing", "active"];\n',
  });
  assert.equal(demoText("status", member(demo), demo.shapes), "active");
});

test("of two ordinary kinds of user, Member is one and the other has a journey of its own", async (t) => {
  const demo = await demoOf(t, { "src/types.ts": 'export interface Profile { account_type: "shipper" | "carrier" }\nexport const ships = (p: Profile) => p.account_type === "shipper";\n' });
  const who = demoWho("member", ["guest", "member"], demo.shapes);
  assert.deepEqual([bossOf(demo.shapes), demoRow("profiles", who, demo.shapes).account_type, demoRow("profiles", demoWho("shipper", ["guest", "member", "shipper"], demo.shapes), demo.shapes).account_type], ["shipper", "carrier", "shipper"]);
});

test("the app's own dev server is one of the ways: early where it draws the pages, late where it doesn't, never in a copy", () => {
  const names = (demo) => waysOf(demo).map((w) => w.name);
  assert.deepEqual(names({}), ["answers", "inside", "soft", "declared", "fuller"]);
  // Sample rows first, where a table is declared; empty lists behind them
  const listed = names({ uses: { supabase: true }, shapes: { tables: new Map([["orders", { columns: { id: { t: "string" } } }]]) } });
  assert.deepEqual(listed, ["samples", "samples inside", "answers", "inside", "soft", "declared", "fuller"]);
  assert.deepEqual(names({ server: { draws: true } }), ["answers", "server", "inside", "soft", "declared", "fuller"]);
  assert.deepEqual(names({ server: { draws: false }, standIn: {} }), ["answers", "inside", "hook", "soft", "declared", "server", "fuller"]);
  assert.deepEqual(names({ server: { draws: true }, inCopy: true }), ["answers", "inside"]);
});

test("each kind of person the code tells apart is answered as that kind, and a role within one is kept", async (t) => {
  const demo = withServer(await demoOf(t, { "src/types.ts": 'export interface Profile { persona: "recruiter" | "client"; role: "admin" | "user" }\nexport const ok = (p: Profile) => p.persona === "client" || p.role === "admin";\n' }),
    { server: null, people: { recruiter: { persona: "recruiter", role: "admin" }, client: { persona: "client", role: "user" } } });
  const journeys = ["guest", "recruiter", "client"], who = (name) => demoWho(name, journeys, demo.shapes), row = (name) => demoRow("profiles", who(name), demo.shapes);
  assert.equal(demo.server, null, "a dev server that can't answer is no way");
  assert.deepEqual([row("recruiter").persona, row("recruiter").role, who("recruiter").admin], ["recruiter", "admin", true]);
  assert.deepEqual([row("client").persona, row("client").role, who("client").admin], ["client", "user", false]);
});

test("a page the dev server let the demo login into has its versions run with made-up settings, once the person uses it", async (t) => {
  const root = await tempFolder(t, "demo-versions", {
    "app/package.json": { scripts: { dev: "next dev" }, dependencies: { next: "15", react: "18", "next-auth": "5" } },
    "app/app/page.tsx": "export default function Home() { return null; }\n",
    "app/app/dashboard/page.tsx": 'import { redirect } from "next/navigation";\nimport { auth } from "@/auth";\nexport default async function Dashboard() { if (!(await auth())) redirect("/login"); return null; }\n',
    "app/app/login/page.tsx": "export default function Login() { return null; }\n",
    "app/auth.ts": 'import NextAuth from "next-auth";\nexport const { auth, handlers } = NextAuth({ providers: [] });\n',
  });
  process.env.VIBEGARDEN_SESSIONS = join(root, "sessions");
  t.after(() => { delete process.env.VIBEGARDEN_SESSIONS; });
  const server = createServer((_, res) => res.end("ok"));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  // A visitor is sent to sign in; as a demo login the page opens, by the app's own server
  const takePictures = async ({ targets, out, onPicture }) => {
    await mkdir(join(out, "shots"), { recursive: true });
    for (const [i, t] of targets.entries()) {
      const shot = `shots/${t.sketch ? "sketch" : "live"}-${t.role}-${i}-desktop.jpg`, at = new Date().toISOString(), url = `http://localhost${t.url}`;
      await writeFile(join(out, shot), "jpg");
      if (t.sketch) onPicture({ role: t.role, path: t.path, status: "sketch", way: "server", at, url, screenshot: shot, heading: "Dashboard", summary: "", links: [] });
      else if (t.path === "/dashboard") onPicture({ role: t.role, path: t.path, status: "redirected", landed: "/login", at });
      else onPicture({ role: t.role, path: t.path, status: "captured", at, url, screenshot: shot, heading: null, summary: "", profiles: { desktop: shot }, outcomes: { desktop: { status: "captured" } }, links: [] });
    }
  };
  const garden = createGarden({ repo: join(root, "app"), out: join(root, "out"), appUrl: `http://127.0.0.1:${server.address().port}`, takePictures, history: false, throttleMs: 0 });
  t.after(() => garden.close());
  await garden.start();
  const member = () => garden.graph.roles.find((r) => r.name === "member");
  for (let i = 0; i < 400 && member()?.demo?.state !== "ready"; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual([member().demo.state, member().demo.appData], ["ready", true]);
  assert.ok(!garden.demoWaysFor("member", "/dashboard").includes("server"), "a version runs on a server of its own");
  assert.ok(!garden.demoWaysFor("member", "/dashboard").includes(COPY), "nothing is run before the person uses it");
  // With the person's own sign-in saved, no try is spent on one no version lets in
  const { lastWays } = await import("../src/signin-ways.mjs"), known = lastWays(join(root, "out", "signin", "ways.json"));
  known.learn("member", "server");
  await known.settled;
  const again = createGarden({ repo: join(root, "app"), out: join(root, "out"), appUrl: `http://127.0.0.1:${server.address().port}`, takePictures, history: false, throttleMs: 0 });
  t.after(() => again.close());
  await again.start();
  for (let i = 0; i < 400 && again.graph.roles.find((r) => r.name === "member")?.demo?.state !== "ready"; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(again.demoWaysFor("member", "/dashboard", { held: true }), [PERSON_ALONE]);
  assert.ok(!again.demoWaysFor("member", "/dashboard").includes(PERSON_ALONE), "nobody's saved: a demo login is all there is");
  assert.ok(!again.demoWaysFor("member", "/login", { held: true }).includes(PERSON_ALONE), "a page a visitor opens needs nobody's data");
  assert.equal(await garden.useDemo("member", true), true);
  assert.deepEqual(garden.demoWaysFor("member", "/dashboard"), [COPY, COPY_INSIDE], "no database of its own: nothing to put sample rows in");
});

test("a page that broke in a copy with sample rows is opened again in one without, and no other is", () => {
  const p = { role: "member", path: "/a", status: "sketch", copy: true };
  for (const reason of ["Answered HTTP 500", "Showed an error of its own", "Showed a blank page"]) assert.equal(brokeOnRows({ ...p, reason }), true, reason);
  for (const other of [{ reason: "Went to /b instead" }, { reason: "Sign-in gate" }, { reason: "Answered HTTP 500", bare: true }, { reason: "Answered HTTP 500", copy: false }, { screenshot: "a.jpg" }]) assert.equal(brokeOnRows({ ...p, ...other }), false);
  assert.equal(brokeOnRows(undefined), false);
});

test("a version is opened with sample rows first where they worked, and with its lists empty next, in case it breaks on one", async (t) => {
  const root = await tempFolder(t, "demo-samples", {
    "app/package.json": { scripts: { dev: "vite" }, dependencies: { react: "18", "react-router-dom": "6", "@supabase/supabase-js": "2" }, devDependencies: { vite: "6" } },
    "app/src/App.tsx": 'import { createClient } from "@supabase/supabase-js";\nimport { Navigate, Route, Routes } from "react-router-dom";\nexport const supabase = createClient("http://127.0.0.1:1", "anon");\nconst Guard = ({ user, children }) => (user ? children : <Navigate to="/login" />);\nexport default () => <Routes><Route path="/" element={<p />} /><Route path="/login" element={<p />} /><Route path="/orders" element={<Guard><p /></Guard>} /><Route path="/reports" element={<Guard><p /></Guard>} /></Routes>;\n',
  });
  process.env.VIBEGARDEN_SESSIONS = join(root, "sessions");
  t.after(() => { delete process.env.VIBEGARDEN_SESSIONS; });
  const server = createServer((_, res) => res.end("ok"));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const takePictures = async ({ targets, out, onPicture }) => {
    await mkdir(join(out, "shots"), { recursive: true });
    for (const [i, t] of targets.entries()) {
      const shot = `shots/${t.sketch ? "sketch" : "live"}-${t.role}-${i}-desktop.jpg`, at = new Date().toISOString(), url = `http://localhost${t.url}`;
      await writeFile(join(out, shot), "jpg");
      if (t.sketch) onPicture({ role: t.role, path: t.path, status: "sketch", ...(t.path === "/reports" ? { way: "answers" } : { way: "samples", ...(t.path === "/orders" ? { samples: true } : {}) }), at, url, screenshot: shot, heading: null, summary: "", links: [] });
      else if (["/orders", "/reports"].includes(t.path)) onPicture({ role: t.role, path: t.path, status: "redirected", landed: "/login", at });
      else onPicture({ role: t.role, path: t.path, status: "captured", at, url, screenshot: shot, heading: null, summary: "", profiles: { desktop: shot }, outcomes: { desktop: { status: "captured" } }, links: [] });
    }
  };
  const garden = createGarden({ repo: join(root, "app"), out: join(root, "out"), appUrl: `http://127.0.0.1:${server.address().port}`, takePictures, history: false, throttleMs: 0 });
  t.after(() => garden.close());
  await garden.start();
  const member = () => garden.graph.roles.find((r) => r.name === "member"), shown = (path) => garden.graph.nodes.find((n) => n.path === path).views.member.evidence.at(-1);
  for (let i = 0; i < 400 && !(member()?.demo?.state === "ready" && member().demo.opened === 2); i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual([member().demo.state, member().demo.samples], ["ready", true]);
  assert.deepEqual([shown("/orders").samples, shown("/reports").samples], [true, undefined], "said of the page that has them alone");
  assert.deepEqual(garden.demoWaysFor("member", "/orders").slice(0, 2), ["samples", "answers"]);
  assert.equal(garden.demoWaysFor("member", "/reports")[0], "answers", "the way that opened it here");
});

test("a no in the app's own words and language is read from its code: shown where a check of the role fails, not where something is missing or on its way", async (t) => {
  const demo = await demoOf(t, { "src/Team.tsx": `
    export function Team() {
      if (!role) return <p>Reading your role now</p>;
      if (!owner) return <p>This shop has no owner</p>;
      if (!isAdmin && loading) return <p>Loading the team</p>;
      if (!isAdmin) return <div>Esta área é exclusiva para administradores (empresa).</div>;
      if (role !== "manager") { return <><h2>Solo per i responsabili</h2><p>Chiedi accesso.</p></>; }
      if (isAdmin) return <p>Welcome back to the team</p>;
      if (!candidate) return <p>No such candidate here</p>;
      if (!canEdit) return <p>Nope</p>;
    }` });
  assert.deepEqual(demo.refusals, ["Esta área é exclusiva para administradores (empresa).", "Solo per i responsabili Chiedi accesso."]);
  assert.ok(refusalsTo("member", journeys, demo).test("Team Esta área é exclusiva para administradores (empresa)."));
  assert.ok(!refusalsTo("admin", journeys, demo)?.test("Esta área é exclusiva para administradores (empresa)."), "whoever runs things is kept from nothing");
});
