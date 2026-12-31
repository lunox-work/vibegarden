import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGraph, routeResolver, title } from "../src/graph.mjs";
import { linkViews, pageById, pageIn, pageNodes, pagesOf } from "../src/pages.mjs";

const ev = (file) => [{ file, line: 1 }];
const scan = {
  webRoot: "src", filesScanned: 4,
  routes: ["/", "/items", "/items/new", "/items/:id", "/dashboard"].map((path) => ({ path, evidence: ev(`src${path}.tsx`) })),
  roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }],
};
const page = (g, role, path) => pageIn(g, role, path) ?? undefined;

test("one node for each page the code names, every journey's view of it found in the code until a browser opens it", () => {
  const g = buildGraph({ repoName: "sample", scan, configRoles: [{ name: "guest" }, { name: "member", storageState: "/private/member.json" }] });
  assert.deepEqual(g.roles.map((r) => [r.name, r.user, r.state, r.status]), [["guest", "Visitor", "Signed out", "source-only"], ["member", "Member", "Signed in", "source-only"]]);
  assert.equal(g.version, 2);
  assert.equal(g.nodes.length, 5, "one node for each page");
  assert.ok(g.nodes.every((n) => n.type === "page" && Object.keys(n.views).join() === "guest,member"), "with a view for each journey");
  assert.ok(pagesOf(g, "member").every((n) => n.status === "source-only"));
  assert.deepEqual(g.edges, [], "nothing is drawn as a link no browser followed");
  assert.deepEqual(page(g, "member", "/items/new").evidence, [{ file: "src/items/new.tsx", line: 1, kind: "source" }]);
  assert.equal(page(g, "member", "/items").id, page(g, "guest", "/items").id, "one id for a page, whoever looks");
  assert.deepEqual([page(g, "member", "/items").role, page(g, "guest", "/items").status], ["member", "source-only"]);
  // What is the page's own is written once: a view holds only what its journey found
  const json = JSON.parse(JSON.stringify(g)), items = json.nodes.find((n) => n.path === "/items");
  assert.deepEqual(items.views.member, { status: "source-only", reason: null });
  assert.equal(items.evidence[0].file, "src/items.tsx");
  // Read back from JSON, each view reads its page through it again
  assert.equal(pageIn(linkViews(json), "guest", "/items").label, "Items");
  // An address names a page as one journey sees it; an older graph's id too
  assert.deepEqual([pageById(g, items.id.replace("route:", "route:member:")).role, pageById(g, items.id).role], ["member", null]);
  assert.doesNotMatch(JSON.stringify(g), /private\/member/, "a saved sign-in's path stays out of the graph");
  assert.deepEqual(g.source, { root: "sample", app: "src", frameworks: [], guessed: false, filesScanned: 4 });
});

test("a role config adds journeys and names who they are", () => {
  const g = buildGraph({ repoName: "sample", scan, configRoles: [{ name: "owner", kind: "context" }, { name: "admin", user: "Editor", label: "On duty" }] });
  assert.deepEqual(g.roles.map((r) => r.name), ["guest", "member", "owner", "admin"]);
  assert.deepEqual((({ user, state }) => [user, state])(g.roles.at(-1)), ["Editor", "On duty"]);
  assert.equal(pagesOf(g, "admin").length, scan.routes.length);
});

test("a page carries its last change and the code behind it, read from git", () => {
  const lastChange = { at: "2026-12-08T10:00:00.000Z", by: "Claude Code", subject: "Add annual plans", files: ["src/items.tsx"] };
  const behind = { at: "2026-12-08T09:00:00.000Z", uses: [{ kind: "api", name: "/api/items" }] };
  const g = buildGraph({ repoName: "sample", scan, lastChanges: new Map([["/items", lastChange]]), behindChanges: new Map([["/items", behind]]) });
  assert.deepEqual([page(g, "guest", "/items").lastChange, page(g, "member", "/items").behind], [lastChange, behind]);
  assert.equal(JSON.stringify(g).split("Add annual plans").length, 2, "kept once, on the page");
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

test("only a language fills a language's place, where another page fits", () => {
  // next-intl with the language hidden (localePrefix: "never")
  const route = routeResolver([{ path: "/:locale" }, { path: "/:locale/calendar" }, { path: "/:locale/blog/:slug" }, { path: "/:locale/blog/new" }], ["en", "gb"]);
  assert.equal(route("/calendar"), "/:locale/calendar", "not an address of the home page");
  assert.equal(route("/en"), "/:locale");
  assert.equal(route("/gb"), "/:locale", "one the code lists");
  assert.equal(route("/en/calendar"), "/:locale/calendar");
  assert.equal(route("/blog/first"), "/:locale/blog/:slug");
  assert.equal(route("/blog/new"), "/:locale/blog/new");
  assert.equal(route("/"), "/");
  // A page of its own beside it comes first
  assert.equal(routeResolver([{ path: "/:lang" }, { path: "/:slug" }])("/about"), "/:slug");
  // A name that isn't about people's languages still has its pages
  assert.equal(routeResolver([{ path: "/:language" }, { path: "/:language/:topic" }])("/rust"), "/:language");
  assert.equal(routeResolver([{ path: "/:language" }, { path: "/:language/:topic" }])("/rust/traits"), "/:language/:topic");
});

test("a page in an account's area (/admin) is in that account's journey alone", () => {
  const areas = { ...scan, routes: [...scan.routes, { path: "/admin", evidence: ev("src/admin.tsx") }, { path: "/admin/posts/:id", evidence: ev("src/admin/post.tsx") }], roles: [...scan.roles, { name: "admin", kind: "account" }] };
  const g = buildGraph({ repoName: "sample", scan: areas });
  assert.deepEqual(g.roles.map((r) => [r.name, r.user, r.state]).at(-1), ["admin", "Admin", "Signed in"]);
  assert.equal(page(g, "guest", "/admin"), undefined);
  assert.equal(page(g, "member", "/admin/posts/:id"), undefined);
  // Still one page: every other journey's view says whose it is
  assert.deepEqual(pageNodes(g).find((n) => n.path === "/admin").views.member.not, { by: "code", for: ["admin"] });
  assert.ok(page(g, "member", "/dashboard"));
  // Admin's tree is the whole app as an admin sees it
  assert.deepEqual(pagesOf(g, "admin").map((n) => n.path), areas.routes.map((r) => r.path));
  // No journey for that account: the pages stay where they were
  assert.ok(page(buildGraph({ repoName: "sample", scan: { ...areas, roles: scan.roles } }), "member", "/admin"));
});
