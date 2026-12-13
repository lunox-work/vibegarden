import assert from "node:assert/strict";
import { test } from "node:test";
import { scanRepository } from "../src/scan.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const repo = (t, files) => tempFolder(t, "scan", files);

test("routes come from app code with file and line; test sources and endpoints are skipped", async (t) => {
  const root = await repo(t, {
    "src/routes.ts": 'export const paths = {\n  about: "/about",\n  item: "/items/:id",\n  api: "/api/items",\n  logo: "/logo.svg",\n};\n',
    "src/match.ts": "export const article = /^\\/articles\\/([^/]+)$/;\n",
    "src/routes.test.ts": 'it("opens", () => visit("/from-a-unit-test"));\n',
    "src/__tests__/nav.ts": 'visit("/from-a-test-folder");\n',
    "src/e2e/flow.ts": 'visit("/from-an-e2e-folder");\n',
  });
  const scan = await scanRepository(root);
  assert.deepEqual(scan.routes.map((r) => r.path), ["/", "/about", "/articles/:id", "/items/:id"]);
  assert.deepEqual(scan.routes.find((r) => r.path === "/about").evidence, [{ file: "src/routes.ts", line: 2, kind: "route-string" }]);
  assert.equal(scan.filesScanned, 2);
});

test("journeys are guessed from names in the code, never from words people read", async (t) => {
  const words = await repo(t, {
    "src/hero.tsx": 'export const Hero = () => <figure><p>The owner and their collaborators</p><img alt="owner" /></figure>;\nexport const copy = "Every owner wins";\n',
  });
  assert.deepEqual((await scanRepository(words)).roles.map((r) => r.name), ["guest"]);

  const code = await repo(t, {
    "src/auth.ts": "export const session = authClient.useSession();\n",
    "src/article.ts": "export function canEdit(article, user) {\n  return article.ownerId === user.id || article.collaborators.includes(user.id);\n}\n",
  });
  const roles = (await scanRepository(code)).roles;
  assert.deepEqual(roles.map((r) => [r.name, r.kind]), [["guest", "account"], ["member", "account"], ["owner", "context"], ["collaborator", "context"]]);
  assert.deepEqual(roles.find((r) => r.name === "owner").evidence, [{ file: "src/article.ts", line: 2, kind: "ownership-code" }]);
});

test("a name that only holds an owner (a shop's owner, a picture's) is not ownership: a bare owner counts when compared with someone", async (t) => {
  // A small business's site: who owns the shop, said on About and Contact
  const shop = await repo(t, {
    "src/auth.ts": "export const session = authClient.useSession();\n",
    "src/business.ts": 'export const BUSINESS = { name: "Mitra", owner: "Tarun", owners: ["Tarun"] };\n',
    "src/About.tsx": 'import { BUSINESS } from "./business";\nexport const About = () => <p>{BUSINESS.owner} runs it</p>;\nexport const Hero = ({ photo = "owner" }) => <img alt={photo} />;\n',
    "src/team.ts": "type Props = { owner?: string; collaborators?: string[] };\nexport const team = (p: Props) => p.collaborators?.length;\n",
  });
  assert.deepEqual((await scanRepository(shop)).roles.map((r) => r.name), ["guest", "member"]);
  // A bare owner or collaborators compared with the person is ownership
  const records = await repo(t, {
    "src/doc.ts": "export const mine = (doc, user) => doc.owner === user.id;\nexport const shared = (doc, user) => doc.collaborators.some((c) => c === user.id);\n",
    "src/note.ts": "export const canSee = (note, me) => me.id == note.owner.id;\n",
  });
  const roles = (await scanRepository(records)).roles;
  assert.deepEqual(roles.map((r) => r.name), ["guest", "owner", "collaborator"]);
  assert.deepEqual(roles.find((r) => r.name === "owner").evidence, [{ file: "src/doc.ts", line: 1, kind: "ownership-code" }, { file: "src/note.ts", line: 1, kind: "ownership-code" }]);
});

test("TanStack file routes drop layout and group folders from the address", async (t) => {
  const root = await repo(t, {
    "src/routes/_authenticated/route.tsx": "export const Route = createFileRoute('/_authenticated')({ component: Layout });\n",
    "src/routes/_authenticated/settings/account.tsx": "export const Route = createFileRoute('/_authenticated/settings/account')({});\n",
    "src/routes/(auth)/sign-in.tsx": "export const Route = createLazyFileRoute('/(auth)/sign-in')({});\n",
    "src/routes/_authenticated/users/$userId.tsx": "export const Route = createFileRoute('/_authenticated/users/$userId')({});\n",
    "src/routes/_authenticated/index.tsx": "export const Route = createFileRoute('/_authenticated/')({});\n",
    "src/features/users.tsx": "const route = getRouteApi('/_authenticated/users/')\n",
    "src/routeTree.gen.ts": "const SettingsAccountRoute = { id: '/_authenticated/settings/account', path: '/account' };\n",
  });
  const scan = await scanRepository(root);
  assert.deepEqual(scan.routes.map((r) => r.path), ["/", "/settings/account", "/sign-in", "/users", "/users/:userId"]);
  assert.deepEqual(scan.routes.find((r) => r.path === "/sign-in").evidence, [{ file: "src/routes/(auth)/sign-in.tsx", line: 1, kind: "file-route" }]);
});

test("an area of the app named for an account (/admin) makes that account a journey, after the other accounts", async (t) => {
  const root = await repo(t, {
    "src/auth.ts": "export const session = authClient.useSession();\n",
    "src/routes.ts": 'export const paths = ["/admin", "/admin/posts", "/staff/rota", "/administrators", "/about"];\n',
    "src/article.ts": "export const mine = (a, u) => a.ownerId === u.id;\n",
  });
  const roles = (await scanRepository(root)).roles;
  assert.deepEqual(roles.map((r) => [r.name, r.kind]), [["guest", "account"], ["member", "account"], ["admin", "account"], ["staff", "account"], ["owner", "context"]]);
  assert.deepEqual(roles.find((r) => r.name === "admin").evidence, [{ file: "src/routes.ts", line: 1, kind: "account-area" }]);
});
