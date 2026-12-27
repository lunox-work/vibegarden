// For whom a rule holds and what sets it off, where the code spells it out,
// and nothing where it doesn't.
// docs/specs/2026-12-26-change-lines-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCode } from "../src/parse-code.mjs";
import { doneFor } from "../src/change-round.mjs";
import { rulesBetween } from "../src/change-rules.mjs";

const side = (files) => ({ text: (file) => files[file] ?? null, resolve: (from, name) => { const at = `${name.replace(/^\.\//, "")}.ts`; return files[at] ? at : null; } });
// "Notes limit | people on Free | pressing “Add”: 5 → 8"
function said(before, after, file = "a.tsx") {
  return rulesBetween([file], side({ [file]: before }), side({ [file]: after })).map((r) => `${[r.thing ?? r.name, r.who ?? "", r.when ?? ""].join(" | ").replace(/[ |]+$/, "")}: ${r.before} → ${r.after}`);
}
// One limit of 5 and then 8, in code round it
const limit = (code, file) => said(code("notes.length >= 5"), code("notes.length >= 8"), file)[0];
const who = (code, file) => /^Notes limit \| ([^|]+?)(?: \|.*)?: 5 → 8$/.exec(limit(code, file))?.[1] ?? null;
const inside = (head, test) => (is) => `export function add(session, notes) { ${head} if (${test(is)}) throw new Error("Too many"); }`;

test("a role, a plan, paying and being signed in, asked beside it", () => {
  assert.equal(who(inside("", (is) => `session.user.plan === "free" && ${is}`)), "people on Free");
  assert.equal(who(inside("", (is) => `${is} && session.user.plan !== "pro"`)), "people not on Pro");
  assert.equal(who(inside("", (is) => `session.user.role !== "admin" && ${is}`)), "everyone but admins");
  assert.equal(who(inside("", (is) => `["admin", "owner"].includes(session.user.role) && ${is}`)), "admins and owners");
  assert.equal(who(inside("", (is) => `(session.user.role === "admin" || session.user.role === "owner") && ${is}`)), "admins and owners");
  assert.equal(who(inside("", (is) => `session.user.role === "team_lead" && ${is}`)), "people with the role “team lead”");
  assert.equal(who(inside("const isFree = session.user.plan === \"free\";", (is) => `isFree && ${is}`)), "people on Free");
  assert.equal(who(inside("", (is) => `!isPro && ${is}`)), "people who don’t pay");
});

test("an if round it and an early return before it", () => {
  assert.equal(who(inside("if (!session?.user) return null;", (is) => is)), "signed-in people");
  assert.equal(who(inside("if (!session?.user) return null; if (session.user.role !== \"admin\") throw new Error(\"No\");", (is) => is)), "admins");
  assert.equal(who((is) => `export function add(session, notes) { if (session.user.plan === "free") { if (${is}) throw new Error("x"); } }`), "people on Free");
  assert.equal(who((is) => `export function add(session, notes) { if (session.user.plan === "pro") { open(); } else { if (${is}) throw new Error("x"); } }`), "people not on Pro");
  assert.equal(who((is) => `export function add(session, notes) { switch (session.user.plan) { case "free": if (${is}) throw new Error("x"); break; default: open(); } }`), "people on Free");
  assert.equal(who((is) => `export async function add(notes) { const user = await requireUser(); if (${is}) throw new Error("x"); }`), "signed-in people");
  // What only asks whether there is anything to do says nothing of who
  assert.equal(who(inside("if (!notes) return; if (!session?.user) return null;", (is) => is)), "signed-in people");
});

test("nothing where it isn't settled: more than one, one that can't be read, or somebody else", () => {
  for (const [why, code] of Object.entries({
    "two": inside("", (is) => `session.user.plan === "free" && session.user.role !== "admin" && ${is}`),
    "a helper": inside("if (canSkip(session.user)) return;", (is) => `session.user.plan === "free" && ${is}`),
    "a flag": inside("if (!flags.limits) return;", (is) => `session.user.plan === "free" && ${is}`),
    "either": inside("", (is) => `(session.user.plan === "free" || session.user.role === "guest") && ${is}`),
    "one in a list": (is) => `export const all = (users, notes) => users.map((user) => { if (user.role === "admin" && ${is}) throw new Error("x"); });`,
    "one looked up": (is) => `export async function go({ params }, notes) { const user = await db.user.findUnique({ where: { id: params.id } }); if (!user) return null; if (${is}) throw new Error("x"); }`,
    "one signing in": (is) => `export async function go(email, notes) { const user = await getUserByEmail(email); if (!user) return null; if (${is}) throw new Error("x"); }`,
    "a card of somebody": (is) => `export function UserCard({ user, notes }) { if (!user) return null; if (${is}) throw new Error("x"); }`,
    "one picked in a form": (is) => `export function Invite({ notes }) { const [role, setRole] = useState("admin"); const go = () => { if (role === "admin" && ${is}) throw new Error("x"); }; }`,
  })) assert.equal(who(code), null, why);
});

test("only what both versions ask: a condition that is another isn't said, one on a limit that is new is", () => {
  const code = (test) => `export function add(session, notes) { if (${test}) throw new Error("Too many"); }`;
  assert.deepEqual(said(code("session.user.plan === \"free\" && notes.length >= 5"), code("session.user.plan === \"pro\" && notes.length >= 8")), ["Session user plan checked: any but free → any but pro", "Notes limit: 5 → 8"]);
  const more = (test) => `export function add(session, notes) { check(notes.length); ${test} save(notes); }`;
  assert.deepEqual(said(more(""), more("if (session.user.plan === \"free\" && notes.length >= 5) throw new Error(\"Too many\");")), ["Notes limit | people on Free: none → 5"]);
  // What changed is who: it is the value, and not said beside it as well
  const page = (role) => `export function Bar({ session }) { return <div>{session.user.role === "${role}" && <button onClick={remove}>Delete</button>}</div>; }`;
  assert.deepEqual(said(page("admin"), page("owner")), ["“Delete” shown to: admin → owner"]);
});

test("each side of a ? : and each row of a table of plans is for its own people", () => {
  const either = (free, paid) => `export function add(session, notes) { const max = session.user.plan === "free" ? ${free} : ${paid}; if (notes.length >= max) throw new Error("Too many"); }`;
  assert.deepEqual(said(either(20, 100), either(10, 100)), ["Max | people on Free: 20 → 10"].map((x) => x.replace("Max", "Notes limit")));
  assert.deepEqual(said(either(20, 100), either(10, 200)), ["Notes limit | people on Free: 20 → 10", "Notes limit | people not on Free: 100 → 200"]);
  // One that can't be read is said as it was
  const odd = (a, b) => `export function add(kind, notes) { const max = kind.big ? ${a} : ${b}; if (notes.length >= max) throw new Error("Too many"); }`;
  assert.deepEqual(said(odd(20, 10), odd(30, 10)), ["Notes limit: 20 or 10 → 30 or 10"]);
  const plans = (n) => `const LIMITS = { free: 3, pro: ${n} }; export function add(plan, notes) { if (notes.length >= LIMITS[plan]) throw new Error("Too many"); }`;
  assert.deepEqual(said(plans(20), plans(50)), ["Notes limit | people on Pro: 20 → 50"]);
  // More is asked of them than their plan
  const some = (n) => plans(n).replace("if (notes", 'if (!isAdmin && notes');
  assert.deepEqual(said(some(20), some(50)), ["Pro notes limit: 20 → 50"]);
});

test("what sets it off: a named button, a named form, one method of an address", () => {
  const page = (use) => (is) => `export function Notes({ notes }) { const add = () => { if (${is}) return; save(notes); }; return <div>${use}</div>; }`;
  assert.equal(limit(page("<button onClick={add}>Add note</button>")), "Notes limit |  | pressing “Add note”: 5 → 8");
  assert.equal(limit(page("<form onSubmit={add}><input /><button>Create</button></form>")), "Notes limit |  | sending the form with “Create”: 5 → 8");
  // In two ways, or by what isn't followed: neither
  assert.equal(limit(page("<button onClick={add}>Add note</button><input onKeyDown={add} />")), "Notes limit: 5 → 8");
  assert.equal(limit(page("<Bar onAdd={add} />")), "Notes limit: 5 → 8");
  const route = (is) => `export async function POST(request) { const notes = await read(request); if (${is}) return Response.json({}, { status: 400 }); }`;
  assert.equal(limit(route, "app/api/notes/route.ts"), "Notes limit |  | sending to /api/notes: 5 → 8");
});

test("a guard by its name, with the roles written in its call, a builder for those signed in, and one handed to a route", () => {
  const route = (guard) => (is) => `export async function add(request, notes) { ${guard} if (${is}) throw new Error("x"); }`;
  assert.equal(who(route("const { error } = await requireAuthAndRole([\"ADMIN\"]); if (error) return error;")), "admins");
  assert.equal(who(route("const { error } = await requireAuthAndRole(); if (error) return error;")), "signed-in people");
  assert.equal(who(route("await requireAdmin(request);")), "admins");
  assert.equal(who((is) => `export const notes = router({ add: protectedProcedure.input(schema).mutation(async ({ ctx, notes }) => { if (${is}) throw new Error("x"); }) });`), "signed-in people");
  assert.equal(who((is) => `app.post("/notes", requireAuth, async (c, notes) => { if (${is}) throw new Error("x"); });`), "signed-in people");
  // Asking for more than can be read
  assert.equal(who(route("await requireRole(needed);")), null);
  assert.equal(who(route("await requireUser({ plan: true });")), null);
  assert.equal(who((is) => `export const notes = router({ add: publicProcedure.mutation(async ({ ctx, notes }) => { if (${is}) throw new Error("x"); }) });`), null);
});

test("what a function newly does is for some where each place that does it is", () => {
  const of = (body, facts) => { const source = parseCode(`export async function add(session, form) { ${body} }`, false); return doneFor({ source, units: [{ names: ["add"], node: source.statements[0], skip: new Set(), side: false }] }, ["add"], facts); };
  const asks = 'if (!session?.user) throw new Error("Unauthorized"); if (session.user.role !== "admin") throw new Error("Not allowed");', adds = "await prisma.note.create({ data: { a: 1 } });";
  assert.deepEqual(of(`${asks} ${adds}`, ["add note"]), ["admins"]);
  assert.deepEqual(of(`${asks} const all = await prisma.$transaction(async (tx) => { await tx.note.create({ data: { a: 1 } }); });`, ["add note"]), ["admins"]);
  // Done before it is asked, too
  assert.deepEqual(new Set(of(`${adds} ${asks} ${adds}`, ["add note"])), new Set([null, "admins"]));
  // Refusing somebody signed out says whom by itself, and in a helper it isn't seen
  assert.deepEqual(of(asks, ["stop Unauthorized"]), [null]);
  assert.deepEqual(of(`${asks} addNote();`, ["add note"]), [null]);
});
