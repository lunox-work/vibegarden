// The kinds of people an app's code tells apart, and the journeys they make
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGraph } from "../src/graph.mjs";
import { scanRepository } from "../src/scan.mjs";
import { putFiles, tempFolder } from "./fixtures/folder.mjs";

const page = "export default () => null;\n";
async function rolesOf(t, files, name = "people") {
  const root = await tempFolder(t, name);
  await putFiles(root, { "package.json": { name: "app", dependencies: { next: "16", "next-auth": "5" } }, "app/page.tsx": page, "auth.ts": 'import NextAuth from "next-auth";\nexport const { auth } = NextAuth({});\n', ...files });
  const scan = await scanRepository(root);
  return { scan, roles: scan.roles.map((r) => [r.name, r.fields]), graph: buildGraph({ repoName: "app", scan }) };
}
const guard = (field, value) => `export default async function P() {\n  const s = await auth();\n  if (s.user.${field} !== "${value}") redirect("/");\n  return null;\n}\n`;

test("each kind of person a page lets in is a journey, with the one no page checks for, and no Member beside them", async (t) => {
  const { roles, graph } = await rolesOf(t, {
    "lib/types.ts": 'export type Persona = "recruiter" | "candidate" | "client";\nexport type Mood = "idle" | "client";\n',
    "app/client/page.tsx": guard("persona", "client"), "app/hire/page.tsx": guard("persona", "recruiter"),
    "app/team/page.tsx": guard("role", "admin"),
  });
  assert.deepEqual(roles, [["guest", undefined], ["client", { persona: "client", role: "admin" }], ["recruiter", { persona: "recruiter", role: "admin" }], ["candidate", { persona: "candidate", role: "admin" }]]);
  assert.deepEqual(graph.roles.map((r) => r.user), ["Visitor", "Client", "Recruiter", "Candidate"]);
});

test("with no kinds, each role compared is one beside Member; an area's own account is the same one", async (t) => {
  const { roles, graph } = await rolesOf(t, { "lib/t.ts": 'type Role = "admin" | "user" | "hiring_manager";\n', "app/admin/page.tsx": guard("role", "admin"), "app/interviews/page.tsx": guard("role", "hiring_manager") });
  assert.deepEqual(roles, [["guest", undefined], ["member", { role: "user" }], ["hiring-manager", { role: "hiring_manager" }], ["admin", { role: "admin" }]]);
  assert.equal(graph.roles.find((r) => r.name === "hiring-manager").user, "Hiring manager");
});

test("what is no kind of person makes no journey: a state, a message's role, a part of the screen, a record's owner, or a compare that decides nothing", async (t) => {
  const { roles } = await rolesOf(t, {
    "app/a.tsx": 'if (session.status === "loading") redirect("/");\nif (message.role === "reviewer") redirect("/");\nif (membership.role === "billing") redirect("/");\nif (role === "dialog") redirect("/");\nif (user.role === "owner") redirect("/");\nif (item.kind === "invoice") redirect("/");\n',
    "app/b.tsx": 'const label = user.role === "chef" ? "Chef" : "Cook";\n',
  });
  assert.deepEqual(roles, [["guest", undefined], ["member", {}]]);
});

test("a role told to a guard, as a prop, an argument or one of a list; roles listed with no plain user leave no Member", async (t) => {
  const market = await rolesOf(t, {
    "lib/types.ts": 'export type Profile = { id: string; role: "seller" | "buyer" | "admin" };\n',
    "app/a.tsx": '<Route path="/listings" element={<Only role="seller"><Listings /></Only>} />\n<ProtectedRoute requireAuth allowedRoles={["seller", "admin"]}>\n<nav role="navigation"><Gate role="dialog">',
  });
  assert.deepEqual(market.roles, [["guest", undefined], ["seller", { role: "seller" }], ["buyer", { role: "buyer" }], ["admin", { role: "admin" }]]);
  const staff = await rolesOf(t, { "db.ts": 'export const role = pgEnum("role", ["admin", "moderator"]);\n', "app/b.ts": 'await requireRole(request, "moderator");\nif (!["admin"].includes(session.user.role)) redirect("/");\n' });
  assert.deepEqual(staff.roles, [["guest", undefined], ["member", { role: "user" }], ["moderator", { role: "moderator" }], ["admin", { role: "admin" }]], "staff alone: everyone else is still someone");
});
