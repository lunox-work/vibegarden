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

test("whether someone is signed in is no kind of person, however it is written", async (t) => {
  const gate = (status) => `export function Gate({ children }) {\n  const auth = useAuth();\n  if (auth.status === "${status}") return <Navigate to="/login" replace />;\n  return children;\n}\n`;
  for (const status of ["signedOut", "signed_out", "loggedOut", "signed-out"]) {
    const { roles } = await rolesOf(t, { "lib/auth.ts": `export type State = { status: "loading" } | { status: "${status}" };\nexport type Stage = "${status}" | "consent" | "app";\n`, "app/gate.tsx": gate(status) });
    assert.deepEqual(roles, [["guest", undefined], ["member", {}]], status);
  }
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

// Spec: docs/specs/2026-12-18-one-node-per-page-design.md
test("a page whose code lets in only some kinds of person is theirs: every other account's view says so, by the guard's file", async (t) => {
  const layout = (value) => `export default async function L({ children }) {\n  const s = await auth();\n  if (s.user.persona !== "${value}") redirect("/");\n  return children;\n}\n`;
  const { scan, graph } = await rolesOf(t, {
    "lib/types.ts": 'export type Persona = "recruiter" | "candidate" | "client";\n',
    "app/client/layout.tsx": layout("client"), "app/client/page.tsx": page, "app/client/reports/page.tsx": page,
    "app/hire/page.tsx": guard("persona", "recruiter"),
    "app/team/page.tsx": guard("role", "admin"),
    "app/inbox/page.tsx": `export default async function P() {\n  const s = await auth();\n  if (s.user.persona === "client") redirect("/client");\n  return null;\n}\n`,
  });
  const whose = (path) => Object.fromEntries(Object.entries(graph.nodes.find((n) => n.path === path).views).map(([role, v]) => [role, v.not ? v.not.for : true]));
  // The layout round a page counts for it, and for the pages under it
  assert.deepEqual(whose("/client"), { guest: true, client: true, recruiter: ["client"], candidate: ["client"] });
  assert.deepEqual(whose("/client/reports"), { guest: true, client: true, recruiter: ["client"], candidate: ["client"] });
  assert.deepEqual(whose("/hire"), { guest: true, client: ["recruiter"], recruiter: true, candidate: ["recruiter"] });
  assert.deepEqual(graph.nodes.find((n) => n.path === "/hire").views.client.not, { by: "code", file: "app/hire/page.tsx", line: 3, for: ["recruiter"] });
  // Every account has the role the guard asks for; a === says nothing
  assert.deepEqual(whose("/team"), { guest: true, client: true, recruiter: true, candidate: true });
  assert.deepEqual(whose("/inbox"), { guest: true, client: true, recruiter: true, candidate: true });
  assert.deepEqual([...scan.guards.keys()].sort(), ["/client", "/client/reports", "/hire", "/team"]);
});

// A pathless `_authenticated` folder whose route only sets a layout (no
// beforeLoad, no redirect) lets everyone in: it names nobody, and no page
// is anyone's. Member comes only once the garden's pictures say so
// (likeVisitorOf in src/pictures.mjs, the same as Visitor where no page asks).
// Spec: docs/specs/2026-12-20-no-false-signin-design.md
test("a layout-only _authenticated folder is no gate: no user, no page anyone's, the sign-in pages are pages", async (t) => {
  const root = await tempFolder(t, "layout-only");
  const route = (path, body = "() => null") => `import { createFileRoute } from "@tanstack/react-router";\nexport const Route = createFileRoute("${path}")({ component: ${body} });\n`;
  await putFiles(root, {
    "package.json": { name: "app", dependencies: { "@tanstack/react-router": "1", react: "19", vite: "7" } },
    "src/routes/__root.tsx": 'import { createRootRoute, Outlet } from "@tanstack/react-router";\nexport const Route = createRootRoute({ component: () => <Outlet /> });\n',
    "src/routes/_authenticated/route.tsx": 'import { createFileRoute } from "@tanstack/react-router";\nimport { AuthenticatedLayout } from "@/components/layout/authenticated-layout";\nexport const Route = createFileRoute("/_authenticated")({ component: AuthenticatedLayout });\n',
    "src/components/layout/authenticated-layout.tsx": 'import { Outlet } from "@tanstack/react-router";\nexport function AuthenticatedLayout() { return <div className="layout"><Outlet /></div>; }\n',
    "src/routes/_authenticated/index.tsx": route("/_authenticated/"),
    "src/routes/_authenticated/tasks/index.tsx": route("/_authenticated/tasks/"),
    "src/routes/(auth)/sign-in.tsx": route("/(auth)/sign-in"),
    "src/routes/(auth)/sign-in-2.tsx": route("/(auth)/sign-in-2"),
    "src/routes/(auth)/otp.tsx": route("/(auth)/otp"),
  });
  const scan = await scanRepository(root), graph = buildGraph({ repoName: "app", scan });
  assert.deepEqual(scan.routes.map((r) => r.path), ["/", "/otp", "/sign-in", "/sign-in-2", "/tasks"]);
  assert.deepEqual(scan.roles.map((r) => r.name), ["guest"], "no user from the folder's name");
  assert.equal(scan.guards.size, 0, "the layout lets everyone in");
  assert.ok(graph.nodes.every((n) => !n.views.guest.not), "every page is Visitor's");
});
