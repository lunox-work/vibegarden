import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGraph, title } from "../src/graph.mjs";
import { coverageMarkdown } from "../src/coverage.mjs";

const ev = (file) => [{ file, line: 1 }];
const scan = {
  webRoot: "src", filesScanned: 4,
  routes: ["/", "/items", "/items/new", "/items/:id", "/dashboard"].map((path) => ({ path, evidence: ev(`src${path}.tsx`) })),
  roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }],
};
const configRoles = [{ name: "guest" }, { name: "member", storageState: "/private/member.json" }];
const shot = (s) => [{ kind: "browser", url: "http://localhost/x", screenshot: `shots/${s}.png` }];
const runs = [
  {
    role: "guest", verified: false, capped: false, errors: [],
    attempted: { "/": { key: "a" }, "/items": { key: "b" }, "/items/new": { gate: true }, "/dashboard": { gate: true } },
    nodes: [
      { id: "guest:/:a", role: "guest", type: "page", path: "/", label: "Home", status: "observed", evidence: shot("g1") },
      { id: "guest:/:d", role: "guest", type: "state", path: "/", label: "More details", status: "observed", evidence: shot("g2") },
      { id: "guest:/items:b", role: "guest", type: "page", path: "/items", label: "Items", status: "observed", evidence: shot("g3") },
      { id: "guest:auth-gate:z", role: "guest", type: "state", path: "/", label: "Sign in", status: "observed", gate: true, evidence: shot("g4") },
    ],
    edges: [
      { from: "guest:/:a", to: "guest:/items:b", role: "guest", action: "Items", status: "observed", evidence: [] },
      { from: "guest:/:a", to: "guest:/:d", role: "guest", action: "Details", status: "observed", evidence: [] },
    ],
  },
  {
    role: "member", verified: false, capped: false, errors: [],
    attempted: { "/": { key: "a" }, "/items": { key: "b" }, "/items/new": { key: "c" }, "/dashboard": { gate: true } },
    nodes: ["/", "/items", "/items/new"].map((path, i) => ({ id: `member:${path}:${i}`, role: "member", type: "page", path, label: path, status: "observed", evidence: shot(`m${i}`) })),
    edges: [{ from: "member:/:0", to: "member:/items:1", role: "member", action: "Items", status: "observed", evidence: [] }],
  },
];
const scn = (id, over) => ({ id, page: "/items/new", role: "member", kind: "happy", title: id, writes: false, source: "generated", steps: [{ goto: "/items/new" }], expect: [{ url: "/items/new" }], evidence: [{ file: "src/items/new.tsx", line: 12 }], ...over });
const testSet = {
  pages: {
    "/items/new": { type: "form", gated: true, waive: { boundary: "no limits on this form" } },
    "/items": { type: "list", gated: false, waive: {} },
    "/items/:id": { type: "detail", gated: false, waive: {} },
  },
  tests: [
    scn("new.happy", { behaviors: ["new.autosave"] }),
    scn("new.invalid", { kind: "invalid", source: "user", title: "Empty name is rejected", behaviors: ["new.autosave"] }),
    scn("new.failure", { kind: "failure", writes: true, behaviors: ["new.retry"] }),
    scn("dash.access", { page: "/dashboard", role: "guest", kind: "access", title: "Signed out is sent to sign in" }),
    scn("items.paste", { page: "/items", kind: "custom", label: "Paste from Word", source: "user" }),
    scn("reports.weekly", { page: "/reports/weekly" }),
    scn("admin.only", { role: "admin" }),
  ],
  behaviors: [
    { id: "new.autosave", page: "/items/new", title: "Autosaves the form", trigger: "Typing pauses for a second", unseen: true, evidence: ev("src/items/new.tsx"), source: "generated" },
    { id: "new.retry", page: "/items/new", title: "Retries a failed save", trigger: "Saving gets a 5xx", unseen: true, evidence: ev("src/items/api.ts"), source: "generated" },
    { id: "new.expiry", page: "/items/new", title: "Sends an expired session to sign in", trigger: "A request returns 401", unseen: false, evidence: ev("src/auth.ts"), source: "user" },
    { id: "items.poll", page: "/items", title: "Polls for new items", trigger: "Every 10 seconds", unseen: true, evidence: ev("src/items/index.tsx"), source: "generated" },
    { id: "lost.thing", page: "/nowhere", title: "Lost", trigger: "Never", unseen: false, evidence: ev("src/lost.ts"), source: "generated" },
  ],
  problems: ["generated test #9: kind must be one of …"],
};
const step = (text, screenshot) => ({ text, screenshot });
const testResults = [
  { id: "new.happy", status: "passed", reason: null, steps: [step("Go to /items/new", "shots/h1.png")], expect: [{ text: "URL is /items/new", held: true }], broken: null },
  { id: "new.invalid", status: "failed", reason: null, steps: [step("Go to /items/new", "shots/i1.png")], expect: [{ text: "Visible: text “Name is required”", held: false, saw: "Didn't see the text “Name is required”", raw: "Nothing matched" }], broken: { step: null, expect: "Visible: text “Name is required”", saw: "Didn't see the text “Name is required”", raw: "Nothing matched" } },
  { id: "new.failure", status: "not-run", reason: "Didn't run: it saves data, and saving was off", notRun: "writes", steps: [step("Go to /items/new", null)], expect: [{ text: "URL is /items/new", held: null }], broken: null },
  { id: "dash.access", status: "passed", reason: null, steps: [step("Go to /dashboard", "shots/d1.png")], expect: [{ text: "URL is /items/new", held: true }], broken: null },
];

const build = () => buildGraph({ repoName: "sample", scan, configRoles, runs, baseUrl: "http://localhost:5173", testSet, testResults });
const page = (g, role, path) => g.nodes.find((n) => n.type === "page" && n.role === role && n.path === path);
const leavesOf = (g, role, path) => g.nodes.filter((n) => n.type === "test" && n.page === page(g, role, path).id);

test("interface states and the sign-in gate are no longer nodes, and no edge loops onto its own page", () => {
  const g = build();
  assert.equal(g.nodes.filter((n) => n.type === "state").length, 0);
  assert.ok(g.edges.every((e) => e.from !== e.to));
  assert.ok(g.edges.some((e) => e.action === "Items" && e.role === "guest"));
});

test("pages carry their type, gating and the kinds each journey must cover", () => {
  const g = build();
  assert.deepEqual(
    (({ pageType, gated, required, waived }) => ({ pageType, gated, required, waived }))(page(g, "member", "/items/new")),
    { pageType: "form", gated: true, required: ["happy", "invalid", "failure", "recovery"], waived: { boundary: "no limits on this form" } });
  // A guest is turned away from a gated page: only its access leaf is owed
  assert.deepEqual(page(g, "guest", "/items/new").required, ["access"]);
  // The crawl saw the member stopped at sign-in on /dashboard
  assert.deepEqual(page(g, "member", "/dashboard").required, ["access"]);
  assert.equal(page(g, "member", "/dashboard").gated, true);
  // No settings: a static page
  assert.deepEqual((({ pageType, required }) => ({ pageType, required }))(page(g, "member", "/")), { pageType: "static", required: ["happy"] });
});

test("tests become leaves on their page, in leaf order, with their run result", () => {
  const g = build();
  const leaves = leavesOf(g, "member", "/items/new");
  assert.deepEqual(leaves.map((r) => [r.kind, r.status, r.source]), [
    ["happy", "passed", "generated"], ["invalid", "failed", "user"], ["failure", "not-run", "generated"], ["recovery", "missing", "rubric"],
  ]);
  const failed = leaves[1];
  assert.equal(failed.id, "test:member:new.invalid");
  assert.equal(failed.label, "Empty name is rejected");
  assert.equal(failed.path, "/items/new");
  assert.equal(failed.test, "new.invalid");
  assert.deepEqual(failed.broken, { step: null, expect: "Visible: text “Name is required”", saw: "Didn't see the text “Name is required”", raw: "Nothing matched" });
  assert.deepEqual(failed.evidence, [{ kind: "source", file: "src/items/new.tsx", line: 12 }]);
  assert.deepEqual([leaves[2].reason, leaves[2].notRun], ["Didn't run: it saves data, and saving was off", "writes"]);
  assert.equal(leaves[3].label, "Getting back on track after a failed save");
  assert.equal(leaves[3].reason, "No one has tried getting back on track after a failed save yet");
  assert.deepEqual(leaves[3].steps, []);
});

test("timed clips travel with the test and concrete visits confirm only the matching journey's known pages", () => {
  const clip = { video: "clips/member-new.happy.webm", captions: "clips/member-new.happy.vtt", poster: "shots/h1.png" };
  const visits = [
    { path: "/items/42", at: 120 }, { path: "/items/42", at: 360 },
    { path: "/items/missing", at: 450, status: 404 },
    { path: "/dashboard", at: 600 }, { path: "/unmapped", at: 700 },
  ];
  const steps = [{ ...testResults[0].steps[0], at: 0, ms: 700 }];
  const expect = [{ ...testResults[0].expect[0], at: 800, ms: 30 }];
  const timed = { ...testResults[0], clip, visits, steps, expect, flaky: true };
  const g = buildGraph({ repoName: "sample", scan, configRoles, runs, baseUrl: "http://localhost:5173", testSet, testResults: [timed], full: false });
  assert.equal(g.run.full, false);
  const recorded = g.nodes.find((n) => n.test === "new.happy");
  assert.deepEqual([recorded.clip, recorded.visits, recorded.steps, recorded.expect, recorded.flaky], [clip, visits, steps, expect, true]);
  const found = page(g, "member", "/items/:id");
  assert.equal(found.status, "observed");
  assert.deepEqual(found.evidence.filter((e) => e.kind === "browser"), [{ kind: "browser", url: "http://localhost:5173/items/42" }]);
  assert.equal(page(g, "guest", "/items/:id").status, "source-only");
  assert.equal(page(g, "member", "/dashboard").status, "blocked");
  assert.equal(page(g, "member", "/unmapped"), undefined);
  assert.deepEqual(g.edges, build().edges, "visits do not create edges");
  const coverage = coverageMarkdown(g, scan, runs);
  assert.match(coverage, /Partial run\./);
  assert.match(coverage, /new\.happy — failed once, then passed/);
  assert.doesNotMatch(coverage, /## Saves/, "nothing to say about saves");
  const guarded = coverageMarkdown({ ...g, guard: { uncovered: ["abc.supabase.co"], crawlStopped: ["POST /api/visits", "POST /rest/v1/views on abc.supabase.co"] } }, scan, runs);
  assert.match(guarded, /## Saves\n\nThis app sent saves to abc\.supabase\.co, which the guard doesn't cover\. Add it to settings\.writeHosts in the test file\.\n\nOpening pages, the guard stopped 2 saves:\n\n- POST \/api\/visits\n- POST \/rest\/v1\/views on abc\.supabase\.co\n/);
});

test("a covered kind draws no missing leaf; uncovered required kinds do", () => {
  const g = build();
  assert.deepEqual(leavesOf(g, "guest", "/dashboard").map((r) => [r.kind, r.status]), [["access", "passed"]]);
  assert.deepEqual(leavesOf(g, "guest", "/items/new").map((r) => [r.kind, r.status]), [["access", "missing"]]);
  assert.deepEqual(leavesOf(g, "member", "/items").map((r) => [r.kind, r.status]), [
    ["happy", "missing"], ["empty", "missing"], ["boundary", "missing"], ["failure", "missing"], ["custom", "not-run"],
  ]);
  assert.equal(leavesOf(g, "member", "/items").at(-1).label, "items.paste");
  assert.equal(leavesOf(g, "member", "/items").at(-1).customLabel, "Paste from Word");
  assert.deepEqual(leavesOf(g, "member", "/items/:id").map((r) => r.kind), ["happy", "failure", "access"]);
});

test("a test on an unknown route sits on its closest page; an unknown role is a problem", () => {
  const g = build();
  assert.ok(leavesOf(g, "member", "/").some((r) => r.test === "reports.weekly"));
  assert.ok(!g.nodes.some((n) => n.test === "admin.only"));
  const problems = g.testProblems.join("\n");
  assert.match(problems, /reports\.weekly.*\/reports\/weekly.*\//);
  assert.match(problems, /admin\.only.*admin/);
  assert.match(problems, /generated test #9/);
});

test("behaviors sit on their page in every journey, with a result from the tests that exercise them", () => {
  const g = build();
  const behaviorsOn = (g, role, path) => g.nodes.filter((n) => n.type === "behavior" && n.page === page(g, role, path).id);
  // Written order; one failed link fails the behavior; a not-run link proves nothing
  assert.deepEqual(behaviorsOn(g, "member", "/items/new").map((n) => [n.behavior, n.status]), [["new.autosave", "failed"], ["new.retry", "untested"], ["new.expiry", "untested"]]);
  const autosave = behaviorsOn(g, "member", "/items/new")[0];
  assert.deepEqual(autosave, {
    id: "behavior:member:new.autosave", type: "behavior", role: "member", page: page(g, "member", "/items/new").id, path: "/items/new", behavior: "new.autosave",
    title: "Autosaves the form", label: "Autosaves the form", trigger: "Typing pauses for a second", unseen: true, source: "generated", status: "failed",
    tests: ["test:member:new.happy", "test:member:new.invalid"], evidence: [{ kind: "source", file: "src/items/new.tsx", line: 1 }],
  });
  assert.deepEqual(leavesOf(g, "member", "/items/new")[0].behaviors, ["behavior:member:new.autosave"]);
  assert.deepEqual(leavesOf(g, "member", "/items/new").at(-1).behaviors, [], "a missing leaf links nothing");
  // Every journey has the behaviors; the guest exercises none of them
  assert.deepEqual(behaviorsOn(g, "guest", "/items/new").map((n) => n.status), ["untested", "untested", "untested"]);
  assert.deepEqual(behaviorsOn(g, "member", "/items").map((n) => n.behavior), ["items.poll"]);
  // A behavior on an unknown route hangs on its closest page, said once
  assert.equal(g.testProblems.filter((p) => /lost\.thing/.test(p)).length, 1);
  assert.deepEqual(behaviorsOn(g, "member", "/").map((n) => n.behavior), ["lost.thing"]);
});

test("the coverage report lists each journey's behaviors, untested first", () => {
  const md = coverageMarkdown(build(), scan, runs);
  assert.ok(md.indexOf("## Test coverage") < md.indexOf("## Behaviors") && md.indexOf("## Behaviors") < md.indexOf("## Not run"));
  assert.match(md, /\*\*member:\*\* 5 behaviors · 0 proven · 1 failed · 4 untested/);
  const block = md.slice(md.indexOf("- `/items/new`", md.indexOf("### member", md.indexOf("## Behaviors"))));
  assert.match(block, /^- `\/items\/new`\n  - untested · Retries a failed save · out of sight — when saving gets a 5xx · new\.failure \(not-run\)\n  - untested · Sends an expired session to sign in — when a request returns 401 · no test links it\n  - failed · Autosaves the form · out of sight — when typing pauses for a second · new\.happy \(passed\), new\.invalid \(failed\)/);
});

test("without test files a page has no leaves; the rubric's pending leaves come with the agent's suite", () => {
  const g = buildGraph({ repoName: "sample", scan, configRoles, runs, baseUrl: null });
  assert.deepEqual(g.nodes.filter((n) => n.type === "test"), []);
  assert.deepEqual(g.testProblems, []);
  const suite = buildGraph({ repoName: "sample", scan, configRoles, runs, baseUrl: null, testSet: { tests: [], pages: { "/": { type: "static" } }, behaviors: [], problems: [] } });
  assert.ok(suite.nodes.filter((n) => n.type === "test").every((n) => n.status === "missing"));
  assert.deepEqual(leavesOf(suite, "member", "/").map((r) => r.kind), ["happy"]);
});

test("the coverage report leads with failures, then a kind table per journey, then what did not run", () => {
  const g = build();
  const md = coverageMarkdown(g, scan, runs);
  const at = (s) => { const i = md.indexOf(s); assert.ok(i >= 0, `missing ${s}`); return i; };
  assert.ok(at("## Failing tests") < at("## Test coverage") && at("## Test coverage") < at("## Not run") && at("## Not run") < at("## Test file problems") && at("## Test file problems") < at("## Journeys"));
  assert.match(md, /- member · `\/items\/new` · invalid · Empty name is rejected — Visible: text “Name is required”: Didn't see the text “Name is required” \(raw: Nothing matched\) · shots\/i1\.png/);
  assert.match(md, /\| Page \| Type \| happy \| empty \| boundary \| invalid \| failure \| access \| recovery \| custom \|/);
  assert.match(md, /\| `\/items\/new` \| form \| ✓ \|  \| waived: no limits on this form \| ✗ \| ○ \|  \| — \|  \|/);
  assert.match(md, /\*\*member:\*\* \d+ required · 1 passed · 1 failed · 3 not run · \d+ missing · 1 waived/);
  assert.match(md, /- Didn't run: it saves data, and saving was off — 1: new\.failure\. To run: Run vibegarden test with --reset and the app's reset command, or with --allow-writes when it has none\./);
  assert.match(md, /A passed test proves only what its expectations check/);
});

test("pages that share a heading are named by their address instead", () => {
  const shared = {
    webRoot: "src", filesScanned: 1,
    routes: ["/", "/settings", "/settings/account", "/forgot-password", "/otp"].map((path) => ({ path, evidence: ev(`src${path}.tsx`) })),
    roles: [{ name: "guest", kind: "account" }],
  };
  const page = (path, label) => ({ id: `guest:${path}:x`, role: "guest", type: "page", path, label, status: "observed", evidence: shot(path.slice(1) || "home") });
  const g = buildGraph({ repoName: "demo", scan: shared, baseUrl: "http://localhost:5173", runs: [{ role: "guest", verified: false, capped: false, errors: [], attempted: {}, edges: [],
    nodes: [page("/", "Dashboard"), page("/settings", "Settings"), page("/settings/account", "Settings"), page("/forgot-password", "Acme"), page("/otp", "Acme")] }] });
  const label = (path) => g.nodes.find((n) => n.type === "page" && n.path === path).label;
  assert.deepEqual(["/", "/settings", "/settings/account", "/forgot-password", "/otp"].map(label), ["Home", "Settings", "Account", "Forgot Password", "Otp"], "Home keeps its name whatever its hero says");
});

test("pages are named from their path; a pattern takes a heading only when several of its pages share it", () => {
  assert.deepEqual(["/", "/settings/billing", "/projects/:id", "/categories/:slug", "/r/:roomId/f/:folderId", "/docs/:slug*", "/:id", "/status"].map(title),
    ["Home", "Billing", "Project", "Category", "Folder", "Doc", "Id", "Status"]);
  const scan = { webRoot: "src", filesScanned: 1, routes: ["/", "/projects/:id", "/teams/:id", "/about"].map((path) => ({ path, evidence: ev(`src${path}.tsx`) })), roles: [{ name: "guest", kind: "account" }] };
  const page = (path, label) => ({ id: `guest:${path}:x`, role: "guest", type: "page", path, label, status: "observed", evidence: shot(path.slice(1).replaceAll("/", "-") || "home") });
  const g = buildGraph({ repoName: "demo", scan, baseUrl: "http://localhost:5173", runs: [{ role: "guest", verified: false, capped: false, errors: [], attempted: {}, edges: [],
    nodes: [page("/projects/1", "Website refresh"), page("/teams/1", "Team"), page("/teams/2", "Team"), page("/about", "About us")] }] });
  const label = (path) => g.nodes.find((n) => n.type === "page" && n.path === path).label;
  assert.equal(label("/projects/:id"), "Project", "one project seen: its title doesn't name the pattern");
  assert.equal(label("/teams/:id"), "Team", "two teams seen with the same heading");
  assert.equal(label("/about"), "About us", "a plain page takes its heading");
});
