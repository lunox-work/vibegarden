import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGraph, routeResolver, title } from "../src/graph.mjs";

const ev = (file) => [{ file, line: 1 }];
const scan = {
  webRoot: "src", filesScanned: 4,
  routes: ["/", "/items", "/items/new", "/items/:id", "/dashboard"].map((path) => ({ path, evidence: ev(`src${path}.tsx`) })),
  roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }],
};
const page = (g, role, path) => g.nodes.find((n) => n.type === "page" && n.role === role && n.path === path);

test("every journey has every page the code names, each found in the code until a browser opens it", () => {
  const g = buildGraph({ repoName: "sample", scan, configRoles: [{ name: "guest" }, { name: "member", storageState: "/private/member.json" }] });
  assert.deepEqual(g.roles.map((r) => [r.name, r.user, r.state, r.status]), [["guest", "Visitor", "Signed out", "source-only"], ["member", "Member", "Signed in", "source-only"]]);
  assert.equal(g.nodes.length, 10);
  assert.ok(g.nodes.every((n) => n.type === "page" && n.status === "source-only"));
  assert.deepEqual(g.edges, [], "nothing is drawn as a link no browser followed");
  assert.deepEqual(page(g, "member", "/items/new").evidence, [{ file: "src/items/new.tsx", line: 1, kind: "source" }]);
  assert.notEqual(page(g, "member", "/items").id, page(g, "guest", "/items").id);
  assert.doesNotMatch(JSON.stringify(g), /private\/member/, "a saved sign-in's path stays out of the graph");
  assert.deepEqual(g.source, { root: "sample", app: "src", frameworks: [], guessed: false, filesScanned: 4 });
});

test("a role config adds journeys and names who they are", () => {
  const g = buildGraph({ repoName: "sample", scan, configRoles: [{ name: "owner", kind: "context" }, { name: "admin", user: "Editor", label: "On duty" }] });
  assert.deepEqual(g.roles.map((r) => r.name), ["guest", "member", "owner", "admin"]);
  assert.deepEqual((({ user, state }) => [user, state])(g.roles.at(-1)), ["Editor", "On duty"]);
  assert.equal(g.nodes.filter((n) => n.role === "admin").length, scan.routes.length);
});

test("a page carries its last change and the code behind it, read from git", () => {
  const lastChange = { at: "2026-12-08T10:00:00.000Z", by: "Claude Code", subject: "Add annual plans", files: ["src/items.tsx"] };
  const behind = { at: "2026-12-08T09:00:00.000Z", uses: [{ kind: "api", name: "/api/items" }] };
  const g = buildGraph({ repoName: "sample", scan, lastChanges: new Map([["/items", lastChange]]), behindChanges: new Map([["/items", behind]]) });
  assert.deepEqual([page(g, "guest", "/items").lastChange, page(g, "member", "/items").behind], [lastChange, behind]);
  assert.equal("lastChange" in page(g, "guest", "/"), false);
});

test("pages are named from their path", () => {
  assert.deepEqual(["/", "/settings/billing", "/projects/:id", "/categories/:slug", "/r/:roomId/f/:folderId", "/docs/:slug*", "/:id", "/status"].map(title),
    ["Home", "Billing", "Project", "Category", "Folder", "Doc", "Id", "Status"]);
  // A parameter beside fixed text in its segment is named by itself, and sits under the page before it
  assert.deepEqual(["/profile/@:user", "/u/@:userId", "/posts/:lang-:slug", "/profile/@:user/posts", "/profile/@:user/:postId"].map(title), ["User", "User", "Lang", "Posts", "Post"]);
});

test("a concrete address belongs to its own route, else the first pattern it matches", () => {
  const route = routeResolver([{ path: "/items/new" }, { path: "/items/:id" }, { path: "/docs/:slug*" }]);
  assert.deepEqual(["/items/new", "/items/42", "/docs/a/b", "/nowhere"].map(route), ["/items/new", "/items/:id", "/docs/:slug*", "/nowhere"]);
  const profile = routeResolver([{ path: "/profile" }, { path: "/profile/@:user" }]);
  assert.deepEqual(["/profile/@ada", "/profile/ada"].map(profile), ["/profile/@:user", "/profile/ada"]);
});

test("a page in an account's area (/admin) is in that account's journey alone", () => {
  const areas = { ...scan, routes: [...scan.routes, { path: "/admin", evidence: ev("src/admin.tsx") }, { path: "/admin/posts/:id", evidence: ev("src/admin/post.tsx") }], roles: [...scan.roles, { name: "admin", kind: "account" }] };
  const g = buildGraph({ repoName: "sample", scan: areas });
  assert.deepEqual(g.roles.map((r) => [r.name, r.user, r.state]).at(-1), ["admin", "Admin", "Signed in"]);
  assert.equal(page(g, "guest", "/admin"), undefined);
  assert.equal(page(g, "member", "/admin/posts/:id"), undefined);
  assert.ok(page(g, "member", "/dashboard"));
  // Admin's tree is the whole app as an admin sees it
  assert.deepEqual(g.nodes.filter((n) => n.role === "admin").map((n) => n.path), areas.routes.map((r) => r.path));
  // No journey for that account: the pages stay where they were
  assert.ok(page(buildGraph({ repoName: "sample", scan: { ...areas, roles: scan.roles } }), "member", "/admin"));
});
