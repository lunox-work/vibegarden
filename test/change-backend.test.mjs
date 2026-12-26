// What a change did to the code behind an app, a line for each part.
// docs/specs/2026-12-23-backend-changes-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { addressOf } from "../src/behind.mjs";
import { backendLines, functionOf, hunksOf, matched, matcherOf, mayBeBehind } from "../src/change-backend.mjs";

const lines = (file, before, after, more = {}) => backendLines({ files: [{ file, before, after }], ...more });
const names = (...args) => lines(...args).map((l) => (l.before !== null || l.after !== null ? `${l.name}: ${l.before ?? "—"} → ${l.after ?? "—"}` : l.name ?? `(${l.about})`));
const ROUTE = (body) => `import { NextResponse } from "next/server";\nexport async function GET() {\n${body}\n}\n`;

test("an API route says its address and what it can newly answer, with its code in both versions", () => {
  const [line, ...rest] = lines("app/api/profile/route.ts", ROUTE("  return NextResponse.json(profile);"), ROUTE('  if (!user) return NextResponse.json({ error: "no" }, { status: 401 });\n  return NextResponse.json(profile);'));
  assert.equal(rest.length, 0);
  assert.equal(line.kind, "backend");
  assert.equal(line.name, "/api/profile: changed, can now answer “sign in first” (401)");
  assert.match(line.code.after.text.slice(...line.code.after.mark), /status: 401/);
  assert.equal(line.code.after.file, "app/api/profile/route.ts");
  assert.deepEqual(lines("app/api/plans/route.ts", null, ROUTE("  return null;"))[0].code.after.mark, [0, 0], "of a new file no line stands out");
  assert.deepEqual(names("app/api/plans/[id]/route.ts", null, ROUTE("  return null;")), ["/api/plans/:id: new"]);
  const [gone] = lines("pages/api/plans.ts", "export default function handler(req, res) { res.json([]); }\n", null);
  assert.equal(gone.name, "/api/plans: removed");
  assert.equal(gone.code.after, undefined, "no After for what is gone");
});

test("what behaves as it did says nothing: comments, types and layout", () => {
  const before = ROUTE("  const all: Plan[] = plans as Plan[];\n  return NextResponse.json(all);");
  assert.deepEqual(lines("app/api/plans/route.ts", before, ROUTE("  // all of them\n  const all = plans;\n\n  return NextResponse.json(\n    all\n  );")), []);
  assert.deepEqual(lines("app/api/plans/route.ts", before, before), []);
  assert.equal(lines("app/api/plans/route.ts", before, ROUTE("  const all = plans.slice(1);\n  return NextResponse.json(all);")).length, 1);
});

test("a server action is said by its name; one that only needed an import still says something", () => {
  const file = "app/actions/projects.ts", action = (body, top = "") => `"use server";\n${top}export async function createProject(form) {\n  ${body}\n}\nexport async function archive(id) { await done(id); }\n`;
  assert.deepEqual(names(file, action("await save(form);"), action("if (count > 3) return;\n  await save(form);")), ["Action create project: changed"]);
  const [line] = lines(file, action("await save(form);"), action("await save(form);", 'import { save } from "@/lib/save";\n'));
  assert.equal(line.name, null, "named by the parts it is behind");
  assert.ok(line.in.includes("createProject"));
});

test("an env file gives the names of its settings, never a value or its text", () => {
  const all = lines(".env", "A=old-secret\nB=1\n", "A=new-secret\nC=other-secret\n");
  assert.deepEqual(all.map((l) => l.name), ["New setting C", "Setting B removed", "Setting A changed"]);
  assert.doesNotMatch(JSON.stringify(all), /secret/);
  assert.ok(all.every((l) => !l.code));
  assert.deepEqual(lines(".env.example", "A=x\n", "A=y\n"), [], "an example's value is nobody's setting");
});

test("schedules, redirects and settings", () => {
  const crons = (schedule) => JSON.stringify({ crons: [{ path: "/api/cron/mail", schedule }] });
  assert.deepEqual(names("vercel.json", crons("0 9 * * *"), crons("0 9,17 * * *")), ["Scheduled job /api/cron/mail: every day at 09:00 UTC → every day at 09:00 and 17:00 UTC"]);
  const next = (rows) => `export default { async redirects() { return [${rows}]; } };\n`;
  const [redirect] = lines("next.config.ts", next(""), next('{ source: "/plans", destination: "/pricing", permanent: true }'));
  assert.deepEqual([redirect.name, redirect.before, redirect.after, redirect.to], ["/plans leads to", "no redirect", "/pricing", "/pricing"]);
  assert.deepEqual(names("next.config.ts", "export default {};\n", "export default { poweredByHeader: false };\n"), ["App settings, “powered by header”: none → no"]);
});

test("a component's own code is what a page shows; of it only what it asks for is said", () => {
  const view = (call, text) => `export default function Page() { const rows = ${call}; return <p>${text}</p>; }\n`, ask = 'supabase.from("projects").select("*")';
  assert.deepEqual(lines("app/page.tsx", view(ask, "One"), view(ask, "Two")), []);
  const [line] = lines("app/page.tsx", view(ask, "One"), view(`${ask}.eq("archived", false)`, "One"));
  assert.deepEqual([line.about, line.keys], ["data", ["table:projects"]]);
});

test("lines a rule has said aren't said again", () => {
  const file = "lib/limits.ts", before = "export const MAX = 80;\nexport const check = (s) => s.length <= MAX;\n", after = before.replace("80", "60");
  assert.equal(lines(file, before, after).length, 1);
  const side = (text) => ({ file, line: 1, text: text.split("\n")[0], mark: [19, 21] });
  assert.deepEqual(lines(file, before, after, { rules: [{ code: { before: side(before), after: side(after) } }] }), []);
});

test("the check before pages open, with the pages its matcher names", () => {
  const guard = (matcher) => `export function proxy(req) { return check(req); }\nexport const config = { matcher: ${matcher} };\n`;
  const [line] = lines("proxy.ts", guard('["/settings"]'), guard('["/settings", "/projects/:path*"]'));
  assert.equal(line.name, "Check before pages open: changed");
  assert.deepEqual(["/projects", "/projects/new", "/settings", "/", "/pricing"].filter((p) => matched(line.matcher, p)), ["/projects", "/projects/new", "/settings"]);
  const but = matcherOf(guard('"/((?!api|_next/static|login).*)"'));
  assert.deepEqual(["/", "/projects", "/login"].map((p) => matched(but, p)), [true, true, false]);
  assert.equal(matcherOf("export function proxy() {}\n"), "all");
  assert.equal(matcherOf("export const config = { matcher: made() };\n"), null, "not written out");
});

test("which files are behind an app, and the address each answers", () => {
  assert.equal(addressOf("src/app/(shop)/api/cart/[id]/route.ts"), "/api/cart/:id");
  assert.equal(addressOf("pages/api/_lib/db.ts"), null);
  assert.equal(functionOf("supabase/functions/send/index.ts"), "send");
  assert.equal(functionOf("supabase/functions/_shared/cors.ts"), null);
  assert.ok(mayBeBehind("api/main.py") && !mayBeBehind("scripts/seed.py") && !mayBeBehind("README.md"));
});

test("runs of lines that differ", () => {
  assert.deepEqual(hunksOf("a\nb\nc\nd\n", "a\nB\nc\nd\ne\n"), [{ a: [1, 2], b: [1, 2] }, { a: [4, 4], b: [4, 5] }]);
  assert.deepEqual(hunksOf("a\n", "a\n"), []);
});

test("a refusal is told by what answers with it, never by a number or a comment", () => {
  const file = "app/api/plans/route.ts", said = (body) => names(file, ROUTE("  return NextResponse.json(all);"), ROUTE(body));
  for (const body of ["  return NextResponse.json(all.slice(0, 400));", "  setTimeout(go, 404);\n  return NextResponse.json(all);", "  // status: 401 when signed out\n  return NextResponse.json(some);", "  log({ status: 404 });\n  return NextResponse.json(all);", "  return NextResponse.json({ status: 404 });"]) assert.deepEqual(said(body), ["/api/plans: changed"], body);
  for (const body of ["  return new Response(null, { status: 403 });", "  return c.json(all, 403);", "  return res.status(403).json(all);", "  throw createError({ statusCode: 403 });", "  return { statusCode: 403 };"]) assert.deepEqual(said(body), ["/api/plans: changed, can now answer “not allowed” (403)"], body);
});

test("what code reads, saves, asks and stops with is said as a person would", () => {
  const file = "app/api/plans/route.ts", said = (body, from = "  return NextResponse.json(all);") => names(file, ROUTE(from), ROUTE(body));
  assert.deepEqual(said('  await supabase.from("projects").delete().eq("id", id);'), ["/api/plans: changed, can now delete from projects"]);
  assert.deepEqual(said("  await db.insert(calendarShares).values(row);"), ["/api/plans: changed, can now add to calendar shares"]);
  assert.deepEqual(said("  await prisma.project.update({ where, data });"), ["/api/plans: changed, can now change project"]);
  assert.deepEqual(said("  await cache.project.delete(id);\n  await list.update(id);"), ["/api/plans: changed"], "not a database's");
  assert.deepEqual(said('  await fetch("https://api.resend.com/emails", mail);'), ["/api/plans: changed, can now contact api.resend.com"]);
  assert.deepEqual(said('  await fetch("http://127.0.0.1:3000/x");'), ["/api/plans: changed"]);
  assert.deepEqual(names("app/actions/add.ts", '"use server";\nexport async function add(form) {\n  await save(form);\n}\n', '"use server";\nexport async function add(form) {\n  if (count >= 3) throw new Error("Upgrade to add more");\n  await save(form);\n}\n'), ["Action add: changed, can now stop with “Upgrade to add more”"]);
  assert.deepEqual(names(file, null, ROUTE('  if (!user) return NextResponse.json({}, { status: 401 });\n  await supabase.from("projects").insert(row);')), ["/api/plans: new, can add to projects"], "of something new, what it does");
});

test("one value written otherwise is said, before and after", () => {
  const file = "lib/billing.ts", plans = (n) => `export const PLANS = [{ id: "team", name: "Team", cents: ${n} }];\n`;
  const [line] = lines(file, plans(1200), plans(1500));
  assert.deepEqual([line.value.of, line.value.called, line.value.before, line.value.after], ["Team", "cents", "1200", "1500"]);
  assert.deepEqual(names("app/api/plans/route.ts", ROUTE('  return db.from("plans").select().limit(20);'), ROUTE('  return db.from("plans").select().limit(50);')), ["/api/plans, “limit”: 20 → 50"]);
  assert.equal(lines(file, plans(1200), plans(1500).replace("Team", "Teams"))[0].value, null, "named otherwise too");
  const two = (a, b) => `export const PLANS = [{ name: "Pro", price: ${a} }, { name: "Team", price: ${b} }];\n`;
  assert.deepEqual(lines(file, two(19, 49), two(24, 59)).map((l) => [l.value.of, l.value.before, l.value.after]), [["Pro", "19", "24"], ["Team", "49", "59"]], "each of them");
  assert.deepEqual(names("app/api/chat/route.ts", ROUTE('  return ask(openai("gpt-4o"));'), ROUTE('  return ask(openai("gpt-4o-mini"));')), ["/api/chat, “openai”: gpt-4o → gpt-4o-mini"]);
  const key = (v) => `export const mail = { apiKey: "${v}" };\n`;
  const [secret] = lines(file, key("abc-old-1"), key("abc-new-2"));
  assert.equal(secret.value, null);
  assert.doesNotMatch(JSON.stringify(secret.code), /abc-/);
});

test("no code shown carries a key", () => {
  const shown = (file, before, after) => JSON.stringify(lines(file, before, after));
  assert.doesNotMatch(shown("app/api/pay/route.ts", ROUTE("  return pay();"), ROUTE('  const s = new Stripe("sk_live_51Habcdefghijklmnop");\n  return pay(s);')), /51Habc/);
  assert.doesNotMatch(shown("wrangler.toml", "name = 'a'\n", "name = 'a'\n[vars]\nMODE = 'quiet-value'\n"), /quiet-value/);
  assert.doesNotMatch(shown("vercel.json", "{}", '{ "env": { "MODE": "quiet-value" } }'), /quiet-value/);
  assert.doesNotMatch(shown("next.config.ts", "export default {};\n", 'export default { env: { MODE: "quiet-value" }, output: "standalone" };\n'), /quiet-value/);
  assert.doesNotMatch(shown("api/app.py", "a = 1\n", "a = 1\nSECRET_KEY = 'quiet-value'\n"), /quiet-value/);
  // The lines of a private key are no names of settings
  const pem = (body) => `A=1\nKEY="-----BEGIN PRIVATE KEY-----\n${body}==\nmore\n-----END PRIVATE KEY-----"\n`;
  assert.deepEqual(names(".env", pem("oldBase64"), pem("newBase64")), ["Setting KEY changed"]);
  assert.deepEqual(names(".env", 'A=1\nNOTE="one\ntwo=2"\n', 'A=1\nNOTE="one\nthree=3"\n'), ["Setting NOTE changed"]);
});

test("a settings file with one value changed says it", () => {
  const vercel = (more) => JSON.stringify({ functions: { "app/api/**": { runtime: "nodejs22.x", ...more } } });
  assert.deepEqual(names("vercel.json", vercel({ memory: 3008 }), vercel({ memory: 2048 })), ["App settings, “memory”: 3008 → 2048"]);
  assert.deepEqual(names("vercel.json", vercel({}), vercel({ maxDuration: 60, memory: 1 })), ["App settings: changed"]);
});

test("tables written in code say what an edit does to them", () => {
  const prisma = (body) => `model Project {\n  id Int @id\n${body}  owner User @relation(fields: [ownerId], references: [id])\n  @@map("projects")\n}\nmodel User {\n  id Int @id\n  model String\n}\n`;
  assert.deepEqual(names("prisma/schema.prisma", prisma("  name String\n"), prisma('  name String?\n  dueDate DateTime @map("due_date")\n')), ["Projects: “name”: required → optional", "Projects: new column “due_date”"]);
  assert.deepEqual(names("prisma/schema.prisma", prisma("  name String\n"), prisma("  name String @default(\"x\")\n")), ["Projects: “name”, value when left empty: none → x"]);
  assert.deepEqual(names("prisma/schema.prisma", prisma("  dueDate DateTime\n"), prisma('  due DateTime @unique @map("dueDate")\n')), ["Projects: “dueDate”: no two rows the same"], "another name in code alone is no news");
  assert.deepEqual(names("prisma/schema.prisma", prisma(""), prisma("").replace("references: [id]", "references: [id], onDelete: Cascade")), ["Projects, when its User row is deleted: not allowed → deleted too"]);
  assert.deepEqual(names("prisma/schema.prisma", prisma(""), `${prisma("")}model Use {\n  model String?\n}\n`), ["Use: new table"], "a column named model is no model");
  const drizzle = (body) => `import { pgTable, text } from "drizzle-orm/pg-core";\nexport const projects = pgTable("projects", {\n  name: text("name"),\n${body}});\n`;
  const [column] = lines("lib/schema.ts", drizzle(""), drizzle('  dueDate: text("due_date"),\n'));
  assert.deepEqual([column.name, column.on], ["Projects: new column “due_date”", "table:projects"]);
  assert.match(column.code.after.text, /dueDate/);
  assert.deepEqual(names("prisma/schema.prisma", prisma("  name String\n"), prisma(""), { migrated: true }), []);
});

test("who a procedure or a server's addresses are for", () => {
  const router = (kind) => `export const projects = router({\n  remove: ${kind}Procedure.input(id).mutation(({ ctx, input }) => ctx.db.project.delete({ where: { id: input } })),\n});\n`;
  assert.deepEqual(names("server/api/projects.ts", router("protected"), router("public")), ["Remove sign-in: needed → not needed"]);
  assert.deepEqual(names("server/api/projects.ts", router("admin"), router("protected")), ["Remove role checked: admin → none"]);
  const server = (more) => `import { Hono } from "hono";\nconst app = new Hono();\n${more}app.get("/api/projects", (c) => c.json(all()));\nexport default app;\n`;
  assert.deepEqual(names("server/index.ts", server('app.use("/api/*", requireAuth);\n'), server("")), ["Everything under /api sign-in: needed → not needed"]);
  assert.deepEqual(names("server/index.ts", server(""), server("app.use(logger());\n")), ["(server)"], "a logger asks nobody in");
});

test("the pages a check lets anyone open, and what a webhook acts on", () => {
  const guard = (list) => `const isPublic = createRouteMatcher([${list}]);\nexport default clerkMiddleware((auth, req) => { if (!isPublic(req)) auth.protect(); });\n`;
  assert.deepEqual(names("middleware.ts", guard('"/", "/pricing"'), guard('"/", "/pricing", "/reports(.*)"')), ["Check before pages open: changed, can now let anyone open /reports"]);
  const hook = (more) => ROUTE(`  switch (event.type) {\n    case "invoice.paid": await paid(event); break;\n${more}  }\n  return new Response("ok");`);
  assert.deepEqual(names("app/api/webhooks/route.ts", hook('    case "customer.subscription.deleted": await ended(event); break;\n'), hook("")), ["/api/webhooks: changed, can no longer act on “customer.subscription.deleted”"]);
  assert.deepEqual(names("app/actions/a.ts", '"use server";\nexport async function invite(to) { await save(to); }\n', '"use server";\nexport async function invite(to) { await save(to); await resend.emails.send({ to }); }\n'), ["Action invite: changed, can now send an email"]);
});

test("the same code put otherwise says nothing, and one option more says its value", () => {
  const file = "app/api/plans/route.ts", before = `import { a } from "@/lib/a";\nimport { b } from "./b";\nexport async function GET(req) {\n  const rows = await a(20);\n  if (!rows) { return b(rows); }\n  return Response.json({ rows });\n}\n`;
  assert.deepEqual(names(file, before, `import { b } from "../b";\nimport { a } from "@/lib/a";\nconst PAGE_SIZE = 20;\nexport const GET = async (request) => {\n  const list = await a(PAGE_SIZE);\n  console.log("listed", list);\n  if (!list) return b(list);\n  return Response.json({ rows: list });\n};\n`), []);
  // A name people outside the function read is no local name
  assert.equal(names(file, before, before.replace("{ rows })", "{ items: rows })")).length, 1);
  assert.equal(names(file, before, before.replace("b(rows)", "a(rows)")).length, 1);
  const ask = (more) => ROUTE(`  const out = await generate({ model: "small"${more} });\n  return NextResponse.json(out);`);
  assert.deepEqual(names("app/api/chat/route.ts", ask(""), ask(", temperature: 0.2")), ["/api/chat, “temperature”: none → 0.2"]);
  assert.deepEqual(names("app/api/chat/route.ts", ask(""), `export const maxDuration = 60;\n${ask("")}`), ["/api/chat, “max duration”: none → 60"]);
  const long = (words) => ask(`, system: "You are a helpful assistant who answers ${words} and never makes anything up."`);
  assert.deepEqual(names("app/api/chat/route.ts", long("in one sentence"), long("at length")), ["/api/chat, “system”: reworded"]);
});

test("a schema in code says allowed values, kinds of value and what is kept apart", () => {
  const table = (columns, more = "") => `import { pgEnum, pgTable } from "drizzle-orm/pg-core";\nexport const status = pgEnum("status", ["live"]);\nexport const projects = pgTable("projects", {\n  id: uuid("id").primaryKey(),\n${columns}}${more});\n`;
  assert.deepEqual(names("lib/schema.ts", table('  size: integer("size"),\n  plan: text("plan", { enum: ["free", "pro"] }),\n'), table('  size: numeric("size"),\n  plan: text("plan", { enum: ["free", "pro", "team"] }),\n', ', (t) => [uniqueIndex("one").on(t.size, t.plan), index("two").on(t.plan)]')), [
    "Projects: “size”, kind of value: whole number → number",
    "Projects: “plan”, allowed values: free, pro → free, pro, team",
    "Projects: “plan” and “size”: no two rows the same",
  ]);
  assert.deepEqual(names("lib/schema.ts", table(""), table("").replace('["live"]', '["live", "archived"]')), ["Status: new value “archived”"]);
});
