import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanRepository } from "../src/scan.mjs";

async function repo(t, files) {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-scan-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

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
