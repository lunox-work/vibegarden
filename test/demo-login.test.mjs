// A demo login built from an app's own code (src/demo/): the same account
// every time, with the fields, role and lists that app asks for, and what
// it may never do
import assert from "node:assert/strict";
import { test } from "node:test";
import { demoText, topPlan, DEMO_ID, bossOf, demoPerson, demoRow, demoToken, demoWho, isDemo } from "../src/demo/account.mjs";
import { answerFor } from "../src/demo/answer.mjs";
import { DEMO_SECRET, authJsCookie, canCopy, madeUp, serverOf } from "../src/demo/copy.mjs";
import { keyKind, readDemo } from "../src/demo/read.mjs";
import { answerAppwrite, answerPocketBase, createConvex } from "../src/demo/services.mjs";
import { answerSupabase } from "../src/demo/supabase.mjs";
import { bossWanted, refusalOf, sketchKey, wantedCopies } from "../src/pictures.mjs";
import { appContext, walk } from "../src/routes/files.mjs";
import { isSource } from "../src/source-files.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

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
  assert.match(madeUp("DATABASE_URL", at), /127\.0\.0\.1:9\b/, "a database nothing listens at");
  assert.ok(authJsCookie({ sub: DEMO_ID }, 5).value ?? authJsCookie({ sub: DEMO_ID }, 5));
  assert.match(DEMO_SECRET, /^vibegarden-demo/);
  assert.equal(serverOf({ scripts: { dev: "next dev --turbo" } }).framework, "next");
  assert.equal(canCopy({ scripts: { dev: "next dev" }, dependencies: { next: "15", "@supabase/ssr": "0" } }), true);
  assert.equal(canCopy({ scripts: { dev: "next dev" }, dependencies: { next: "15", "better-auth": "1" } }), false, "a session kept in the app's own database can't be made up");
  assert.equal(canCopy({ scripts: { dev: "vite" }, dependencies: { "@supabase/supabase-js": "2" } }), false, "a browser-only app needs none");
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
});

test("made-up ids are known again wherever they turn up", () => {
  assert.ok(isDemo(`/api/users/${DEMO_ID}`));
  assert.equal(isDemo("/api/users/42"), false);
  assert.equal(typeof wantedCopies, "function");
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
