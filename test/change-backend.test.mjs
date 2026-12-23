// What a change did to the code behind an app, a line for each part.
// docs/specs/2026-12-23-backend-changes-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { backendLines, functionOf, hunksOf, matched, matcherOf, mayBeBehind, routeOf } from "../src/change-backend.mjs";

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
  assert.deepEqual(names("next.config.ts", "export default {};\n", "export default { poweredByHeader: false };\n"), ["App settings: changed"]);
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
  assert.equal(routeOf("src/app/(shop)/api/cart/[id]/route.ts"), "/api/cart/:id");
  assert.equal(routeOf("pages/api/_lib/db.ts"), null);
  assert.equal(functionOf("supabase/functions/send/index.ts"), "send");
  assert.equal(functionOf("supabase/functions/_shared/cors.ts"), null);
  assert.ok(mayBeBehind("api/main.py") && !mayBeBehind("scripts/seed.py") && !mayBeBehind("README.md"));
});

test("runs of lines that differ", () => {
  assert.deepEqual(hunksOf("a\nb\nc\nd\n", "a\nB\nc\nd\ne\n"), [{ a: [1, 2], b: [1, 2] }, { a: [4, 4], b: [4, 5] }]);
  assert.deepEqual(hunksOf("a\n", "a\n"), []);
});
