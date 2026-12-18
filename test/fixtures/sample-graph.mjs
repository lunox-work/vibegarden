// A synthetic Vibegarden graph for renderer tests and visual review. It mixes
// opened, source-only and blocked pages in two journeys, with the dates
// their code last changed and the links between pictured pages, so the
// drawing is exercised the way a real multi-page app would exercise it:
// pages a person can click to (veins), pictured pages nothing links to
// (Changelog, which grows as a sapling by the trunk), a page reached from another branch (Notifications, linked
// from Dashboard, not Settings) and a page that redirects (Onboarding).
// Pages the garden tried and couldn't open fall to the ground: Billing with
// Invoices and Run detail (sign-in gates a member meets), Onboarding (sent
// elsewhere) and Terms (an error). A visitor's gated pages stay on the
// tree: that is the app as built. A journey named in `needs` has no
// sign-in yet ("none": nothing of it was opened) or one that ran out
// ("out": its signed-in pages are stopped at sign-in), and is taped. Its words come from the same rules the
// engine uses (journey names). The sample with tests as leaves, behaviours
// and a recorded clip is set aside in stash/test/fixtures/
import { roleLabel, roleState, roleUser } from "../../src/journeys.mjs";
import { brokenOf, pictureKey, reachOf, signinOf } from "../../src/pictures.mjs";
import { oldShape } from "./old-shape.mjs";

// [path, label, status]; "redirected" is pending, sent to /dashboard;
// "failed" is a picture that was tried and errored
const PAGES = [
  ["/", "Home", "observed"],
  ["/pricing", "Pricing", "observed"],
  ["/pricing/enterprise", "Enterprise", "source-only"],
  ["/signup", "Sign up", "observed"],
  ["/signup/verify", "Verify email", "observed"],
  ["/onboarding", "Onboarding", "redirected"],
  ["/dashboard", "Dashboard", "observed"],
  ["/dashboard/projects", "Projects", "observed"],
  ["/dashboard/projects/:id", "Project", "observed"],
  ["/dashboard/projects/:id/runs", "Runs", "source-only"],
  ["/dashboard/projects/:id/runs/:run", "Run detail", "blocked"],
  ["/dashboard/billing", "Billing", "blocked"],
  ["/dashboard/billing/invoices", "Invoices", "blocked"],
  ["/dashboard/team", "Team", "observed"],
  ["/dashboard/team/roles", "Roles", "source-only"],
  ["/settings", "Settings", "observed"],
  ["/settings/security", "Security", "observed"],
  ["/settings/api-keys", "API keys", "source-only"],
  ["/settings/notifications", "Notifications", "observed"],
  ["/blog", "Blog", "observed"],
  ["/blog/:slug", "Post", "observed"],
  ["/docs", "Docs", "observed"],
  ["/docs/quickstart", "Quickstart", "observed"],
  ["/docs/api", "API reference", "source-only"],
  ["/login", "Log in", "observed"],
  ["/login/reset", "Reset password", "source-only"],
  ["/changelog", "Changelog", "observed"],
  ["/legal/terms", "Terms", "failed"],
];

// The routes each pictured page links to, as the browser saw them
const LINKS = {
  "/": ["/pricing", "/signup", "/login", "/blog", "/docs", "/dashboard", "/settings", "/legal/terms"],
  "/pricing": ["/signup", "/pricing/enterprise"],
  "/signup": ["/signup/verify", "/login"],
  "/login": ["/login/reset", "/signup"],
  "/dashboard": ["/dashboard/projects", "/dashboard/team", "/dashboard/billing", "/settings/notifications", "/onboarding"],
  "/dashboard/projects": ["/dashboard/projects/:id"],
  "/dashboard/projects/:id": ["/dashboard/projects/:id/runs"],
  "/settings": ["/settings/security", "/settings/api-keys"],
  "/blog": ["/blog/:slug"],
  "/docs": ["/docs/quickstart", "/docs/api"],
};

// When each page's code last changed, as minutes before the graph is made,
// so a preview reads the same whenever it is built: [path, minutes ago, who
// (or null for work not committed), the commit's subject, files touched]
const CHANGES = [
  ["/pricing", 4, null, null, 2],
  ["/signup", 95, "Claude Code", "Let people sign up with a magic link", 1],
  ["/dashboard/projects/:id", 60 * 26, "Lovable", "Add an archive button to projects", 3],
  ["/", 60 * 24 * 16, "Sam Lee", "Tighten the hero copy", 1],
  ["/settings", 60 * 24 * 4, "Cursor", "Group the profile fields", 1],
  ["/blog/:slug", 60 * 24 * 70, "Sam Lee", "Show reading time on posts", 1],
  ["/dashboard", 60 * 9, "Claude Code", "Fix the empty state card spacing", 2],
];
const sha = (minutes) => (minutes * 7919).toString(16).slice(-7).padStart(7, "a");
function lastChange(path) {
  const row = CHANGES.find(([p]) => p === path);
  if (!row) return null;
  const [, minutes, by, subject, files] = row;
  const file = `src/routes${path === "/" ? "/index" : path.replace(/:/g, "$")}.tsx`;
  return { at: new Date(Date.now() - minutes * 60e3).toISOString(), file, files, ...(by ? { commit: sha(minutes), subject, by, url: `https://github.com/sample/app/commit/${sha(minutes)}` } : { uncommitted: true }) };
}

// Changes to the code behind a page (src/behind.mjs): [path, minutes ago,
// who (null: not committed), subject, file, the part the page uses (kind,
// name)]. Billing is pending, so its vein stays off the tree. Read by the
// preview and by the viewer's tests, never by sampleGraph itself
const BEHIND = [
  ["/settings", 2, null, null, "app/api/profile/route.ts", "api", "/api/profile"],
  ["/pricing", 12, "Claude Code", "Return annual prices from the plans API", "app/api/plans/route.ts", "api", "/api/plans"],
  ["/signup", 38, "Claude Code", "Send magic links from an edge function", "supabase/functions/send-magic-link/index.ts", "function", "send-magic-link"],
  ["/dashboard/projects/:id", 60 * 5, "Lovable", "Add archived_at to projects", "supabase/migrations/20261209_archive.sql", "table", "projects"],
  ["/blog", 60 * 30, "Sam Lee", "Cache the post list for a minute", "server/posts.ts", "api", "/api/posts"],
  ["/dashboard/billing", 50, "Claude Code", "Charge seats monthly", "supabase/functions/billing/index.ts", "function", "billing"],
];
// A small drawing for the sample app's icon: a blue tile with a white S
const SAMPLE_ICON = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#3d5fa8"/><path d="M21 11.2c-1-1.6-2.9-2.4-5-2.4-3 0-5 1.6-5 3.9 0 5 10.2 3 10.2 7.6 0 2.2-2.1 3.9-5.3 3.9-2.3 0-4.3-1-5.4-2.7" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>').toString("base64")}`;

// More pages nothing links to, of several kinds, so the bed round the
// trunk has a stone for each (src/viewer/ground.js, nurseryGroups): three
// sign-in pages, two legal ones, a help page, a page under Changelog and one
// of its own. Each journey that has Changelog gets them, pictured as it is
export const NURSERY = [
  ["/forgot-password", "Forgot password"], ["/reset-password", "Reset password"], ["/verify-email", "Verify email"],
  ["/privacy", "Privacy"], ["/cookies", "Cookies"], ["/faq", "FAQ"], ["/changelog/2024", "2024"], ["/status", "Status"],
];
export function withNursery(graph, rows = NURSERY) {
  const nodes = [...graph.nodes];
  for (const log of graph.nodes.filter((n) => n.type === "page" && n.path === "/changelog")) {
    for (const [path, label] of rows) nodes.push({ ...log, id: log.id.replace("/changelog", path), path, label, reach: null });
  }
  return { ...graph, nodes };
}

export function withBackendChanges(graph) {
  const nodes = graph.nodes.map((n) => {
    const row = n.type === "page" && BEHIND.find(([p]) => p === n.path);
    if (!row) return n;
    const [, minutes, by, subject, file, kind, name] = row;
    const at = new Date(Date.now() - minutes * 60e3).toISOString();
    return { ...n, behind: { at, file, files: 1, ...(by ? { commit: `${(minutes * 6151).toString(16).slice(-7).padStart(7, "b")}`, subject, by } : { uncommitted: true }), through: { kind, name } } };
  });
  return { ...graph, nodes };
}

// The app's history as the garden puts it on the graph (src/changes.mjs,
// changesForGraph), newest first, as minutes before the graph is made:
// prompts typed to Claude Code, a question and a "commit this" that changed
// nothing, one that changed code no page shows, one not committed yet, one
// long; then commits no prompt made, one built in Lovable, and one no page
// holds; the repository on GitHub
const at = (minutes) => new Date(Date.now() - minutes * 60e3).toISOString();
const files = (...rows) => rows.map(([path, added, removed]) => ({ path, added, removed }));
const sum = (rows, k) => rows.reduce((n, r) => n + r[k], 0);
const meaning = ({ pages = [], pagesBehind = [], byPage = {}, parts = [] }) => ({ pages, shared: [], parts, pagesBehind, byPage });
function prompt({ id, minutes, text, rows = [], landed = [], uncommitted, ...m }) {
  const f = files(...rows);
  return {
    id: `prompt:${id}`, kind: "prompt", at: at(minutes), text, agent: "claude-code", added: sum(f, "added"), removed: sum(f, "removed"), files: f,
    ...(f.length ? { landed, ...(uncommitted ? { uncommitted } : {}), ...meaning(m) } : {}),
  };
}
function commit({ id, minutes, label, by, rows, ...m }) {
  const f = files(...rows);
  return { id: `commit:${id}`, kind: "commit", at: at(minutes), label, labelFrom: "subject", added: sum(f, "added"), removed: sum(f, "removed"), files: f, by, subject: label, url: `https://github.com/sam/app/commit/${id}`, ...meaning(m) };
}
const LONG_PROMPT = [
  "Let people sign up with a magic link instead of a password.",
  "The sign up page asks for an email only, sends the link with the send-magic-link function, and the verify page says to check the inbox, with a button to send it again after thirty seconds.",
  "Keep the existing password sign in working for people who already have one, and don't change the log in page.",
  "Here is the error I saw when I tried it on my phone:",
  "TypeError: Cannot read properties of undefined (reading 'email')\n    at SignUp (src/routes/signup.tsx:41:22)\n    at renderWithHooks (react-dom.development.js:16305:18)",
].join("\n\n");
const MAGIC = "5f0e2b9c41d7a3e8b6c0f2a9d4e1b7c3a8f5e0d2";
export function withChanges(graph) {
  return { ...graph, changes: [
    prompt({ id: "a1c4e7f0", minutes: 3, text: "Show yearly prices on the pricing page, with the saving in a badge. Monthly stays the default.", uncommitted: true,
      rows: [["src/routes/pricing.tsx", 48, 12], ["src/components/PriceToggle.tsx", 61, 0]],
      pages: ["/pricing"], byPage: { "/pricing": { files: ["src/components/PriceToggle.tsx", "src/routes/pricing.tsx"] } } }),
    prompt({ id: "b7d2f9a3", minutes: 8, text: "Where does the pricing page get its prices from? Don't change anything." }),
    prompt({ id: "c9e1a4b6", minutes: 93, text: "Commit this" }),
    prompt({ id: "d2f8b5c1", minutes: 95, text: "ok, and make the button say Send link", landed: [MAGIC],
      rows: [["src/routes/signup.tsx", 1, 1]], pages: ["/signup"], byPage: { "/signup": { files: ["src/routes/signup.tsx"] } } }),
    prompt({ id: "e5a3c8d0", minutes: 117, text: LONG_PROMPT, landed: [MAGIC],
      rows: [["src/routes/signup.tsx", 111, 63], ["src/routes/signup/verify.tsx", 37, 5], ["supabase/functions/send-magic-link/index.ts", 58, 0]],
      pages: ["/signup", "/signup/verify"], pagesBehind: ["/signup"], parts: [{ kind: "function", name: "send-magic-link" }],
      byPage: { "/signup": { files: ["src/routes/signup.tsx"], parts: [{ kind: "function", name: "send-magic-link" }] }, "/signup/verify": { files: ["src/routes/signup/verify.tsx"] } } }),
    prompt({ id: "a6c0e3f8", minutes: 60 * 5, text: "Log each failed sign-in in the audit table.", landed: ["d4b8f2a6c0e5b9d3f7a1c5e9b3d7f1a5c9e3b7d0"],
      rows: [["supabase/migrations/20261214_audit.sql", 12, 0]] }),
    prompt({ id: "f1b6d4e9", minutes: 60 * 9, text: "The empty state card on the dashboard sits too close to the header. Give it room.", landed: ["9d3b7a1e05c2f8d4a6b0e3c9f1a7d5b2e8c4f0a6"],
      rows: [["src/routes/dashboard.tsx", 6, 9], ["src/components/EmptyState.tsx", 3, 3]], pages: ["/dashboard"], byPage: { "/dashboard": { files: ["src/routes/dashboard.tsx"] } } }),
    commit({ id: "c2e8a4f6b0d3e9c5a1f7b3d0e6c2a8f4b1d7e3c9", minutes: 60 * 26, label: "Add an archive button to projects", by: "Lovable",
      rows: [["src/routes/dashboard/projects/:id.tsx", 41, 3], ["supabase/migrations/20261213_archive.sql", 9, 0]],
      pages: ["/dashboard/projects/:id"], pagesBehind: ["/dashboard/projects", "/dashboard/projects/:id"], parts: [{ kind: "table", name: "projects" }],
      byPage: { "/dashboard/projects/:id": { files: ["src/routes/dashboard/projects/:id.tsx"], parts: [{ kind: "table", name: "projects" }] }, "/dashboard/projects": { parts: [{ kind: "table", name: "projects" }] } } }),
    commit({ id: "e4a0c6f2d8b5e1a7c3f9d6b2e8a4c0f7d3b9e5a1", minutes: 60 * 24 * 4, label: "Group the profile fields", by: "Cursor",
      rows: [["src/routes/settings.tsx", 22, 30]], pages: ["/settings"], byPage: { "/settings": { files: ["src/routes/settings.tsx"] } } }),
    commit({ id: "f6c2e8a4b1d7f3c9e5a2d8b4f0c6e3a9d5b1f7c4", minutes: 60 * 24 * 16, label: "Tighten the hero copy", by: "Sam Lee",
      rows: [["src/routes/index.tsx", 4, 7]], pages: ["/"], byPage: { "/": { files: ["src/routes/index.tsx"] } } }),
    commit({ id: "a8e4c0f6d2b9e5a1c7f3d0b6e2a8c4f1d7b3e9a5", minutes: 60 * 24 * 20, label: "Bump the dependencies", by: "Sam Lee",
      rows: [["package.json", 9, 9], ["package-lock.json", 412, 388]] }),
    commit({ id: "b0f6d2a8e5c1f7b3d9a6e2c8f4b0d7a3e9c5f1b8", minutes: 60 * 24 * 70, label: "Show reading time on posts", by: "Sam Lee",
      rows: [["src/routes/blog/:slug.tsx", 14, 2]], pages: ["/blog/:slug"], byPage: { "/blog/:slug": { files: ["src/routes/blog/:slug.tsx"] } } }),
  ] };
}

export function sampleGraph({ roles = ["member", "guest"], needs = {} } = {}) {
  const nodes = [];
  for (const role of roles) {
    // A journey whose sign-in ran out sees what a visitor does
    const guest = role === "guest" || needs[role] === "out", untried = needs[role] === "none";
    for (const [path, label, status] of PAGES) {
      const signedIn = /^\/(dashboard|settings|onboarding)/.test(path);
      const redirect = !untried && status === "redirected" && !(guest && signedIn);
      const failed = !untried && status === "failed";
      const s = untried ? "source-only" : guest && signedIn ? "blocked" : redirect ? "blocked" : failed ? "source-only" : status;
      const page = { id: `p:${role}:${path}`, role, type: "page", path, label, status: s, reason: redirect ? "Went to /dashboard instead" : s === "blocked" ? "Sign-in gate" : failed ? "Answered HTTP 500" : null,
        evidence: [{ kind: "source", file: `src/routes${path === "/" ? "/index" : path}.tsx`, line: 12 }, ...(s === "observed" ? [{ kind: "browser", url: `http://localhost:5175${path}`, screenshot: `shots/${role}${path.replace(/\W+/g, "-")}.png` }] : [])] };
      const change = lastChange(path);
      if (change) page.lastChange = change;
      nodes.push(page);
    }
  }
  const graph = {
    version: 1, name: "sample-app", generatedAt: "2026-12-04T00:00:00.000Z",
    source: { root: "sample-app", webRoot: "src", filesScanned: 120 }, baseUrl: "http://localhost:5175/",
    roles: roles.map((name) => ({ name, kind: "account", user: roleUser({ name }), state: roleState({ name }), label: roleLabel({ name }), status: "observed", reason: name === "guest" ? "Signed-in pages are gated" : null })),
    nodes, edges: [],
    icon: SAMPLE_ICON, firstCommitDate: "2026-11-20",
  };
  // Links and reach as the engine works them out from pictures
  const pictures = new Map(nodes.filter((n) => n.status === "observed").map((n) => [pictureKey(n.role, n.path), { role: n.role, path: n.path, status: "captured", links: LINKS[n.path] ?? [] }]));
  // And what the garden couldn't open, as the browser left it
  for (const n of nodes) {
    const entry = n.reason === "Sign-in gate" ? { status: "gate" } : n.reason?.startsWith("Went to ") ? { status: "redirected", landed: "/dashboard" } : n.reason ? { status: "failed", reason: n.reason } : null;
    if (entry) pictures.set(pictureKey(n.role, n.path), { role: n.role, path: n.path, ...entry });
  }
  reachOf(graph, pictures);
  signinOf(graph, pictures, new Set(roles.filter((r) => r !== "guest" && needs[r] !== "none")));
  brokenOf(graph, pictures);
  // The viewer's tests are written in the shape a graph had before one
  // node per page, which the viewer still reads
  return oldShape(graph);
}
