// A synthetic Vibegarden graph for renderer tests and visual review. It mixes
// observed, source-only and blocked pages, test leaves with every result
// (one page carries 14, to make it fold), and observed transitions, including
// one that loops back, so the drawing is exercised the way a real multi-page
// app would exercise it. Its words come from the same rules the CLI uses
// (plain sentences, pending sentences, journey names), so the viewer is
// checked on what a real run says.
import { NOT_RUN, patternThing, plainCheck, plainExpect, plainStepError, roleLabel, roleState, roleUser } from "../../src/tests/plain.mjs";
import { pendingSentence, pendingTitle } from "../../src/tests/rubric.mjs";

// [path, label, status, page type, tests as [kind, title, result, custom label]]
const P = "passed", F = "failed", N = "not-run", M = "missing";
const PROJECT = [
  ["happy", "Project opens with its runs", P], ["happy", "Renaming saves", P], ["happy", "Archiving moves it to the archive", F],
  ["failure", "Load error is shown", F], ["failure", "Save error keeps the edit", P], ["failure", "Timeout offers a retry", N],
  ["access", "Signed out is sent to log in", P], ["access", "Another team's project is a 404", P], ["access", "Viewer cannot rename", P], ["access", "Missing id is a 404", P],
  ["custom", "Share link copies", N, "Share"], ["custom", "Share with a teammate", P, "Share"], ["custom", "Keyboard shortcuts open", P, "Shortcuts"], ["custom", "Export as CSV", N, "Export"],
];
const PAGES = [
  ["/", "Home", "observed", "static", [["happy", "Landing loads", P]]],
  ["/pricing", "Pricing", "observed", "static", [["happy", "Plans are listed", P], ["custom", "Annual toggle halves the price", F, "Annual toggle"]]],
  ["/pricing/enterprise", "Enterprise", "source-only", "static", [["happy", "Happy", M]]],
  ["/signup", "Sign up", "observed", "form", [["happy", "Signing up opens verify", P], ["boundary", "A 254-character email is accepted", N], ["invalid", "A bad email is rejected", P], ["failure", "A server error is shown", F], ["recovery", "Recovery", M]]],
  ["/signup/verify", "Verify email", "observed", "form", [["happy", "The right code verifies", P], ["boundary", "Boundary", M], ["invalid", "A wrong code is rejected", P], ["failure", "Failure", M], ["recovery", "Resending a code works", P]]],
  ["/onboarding", "Onboarding", "observed", "form", [["happy", "Finishing opens the dashboard", P], ["boundary", "A 60-character workspace name is cut", N], ["invalid", "An empty workspace name is rejected", P], ["failure", "Failure", M], ["recovery", "Skipping keeps the draft", P]]],
  ["/dashboard", "Dashboard", "observed", "list", [["happy", "Recent projects are listed", P], ["empty", "A new account sees a start card", P], ["boundary", "Fifty projects page", N], ["failure", "A load error is shown", P]]],
  ["/dashboard/projects", "Projects", "observed", "list", [["happy", "Projects are listed", P], ["empty", "Empty", M], ["boundary", "The last page shows", P], ["failure", "A load error is shown", P]]],
  ["/dashboard/projects/:id", "Project", "observed", "detail", PROJECT],
  ["/dashboard/projects/:id/runs", "Runs", "source-only", "list", [["happy", "Happy", M], ["empty", "Empty", M], ["boundary", "Boundary", M], ["failure", "Failure", M]]],
  ["/dashboard/projects/:id/runs/:run", "Run detail", "blocked", "detail", [["happy", "Happy", M], ["failure", "Failure", M], ["access", "Access", M]]],
  ["/dashboard/billing", "Billing", "blocked", "static", [["happy", "Happy", M]]],
  ["/dashboard/billing/invoices", "Invoices", "blocked", "list", [["happy", "Happy", M]]],
  ["/dashboard/team", "Team", "observed", "list", [["happy", "Members are listed", P], ["empty", "A solo team sees invite", P], ["boundary", "Boundary", M], ["failure", "A load error is shown", F]]],
  ["/dashboard/team/roles", "Roles", "source-only", "static", [["happy", "Roles are explained", N]]],
  ["/settings", "Settings", "observed", "form", [["happy", "Profile saves", P], ["boundary", "A long name is cut", P], ["invalid", "Profile form rejects an empty name", P], ["failure", "A save error is shown", P], ["recovery", "Retry after a failed save works", P]]],
  ["/settings/security", "Security", "observed", "form", [["happy", "2FA turns on", P], ["boundary", "Boundary", M], ["invalid", "A wrong 2FA code is rejected", P], ["failure", "Failure", M], ["recovery", "Recovery", M]]],
  ["/settings/api-keys", "API keys", "source-only", "list", [["happy", "Happy", M], ["empty", "Empty", M], ["boundary", "Boundary", M], ["failure", "Failure", M]]],
  ["/settings/notifications", "Notifications", "observed", "static", [["happy", "Toggles save", P]]],
  ["/blog", "Blog", "observed", "list", [["happy", "Posts are listed", P], ["empty", "Empty", M], ["boundary", "Older posts page", P], ["failure", "Failure", M]]],
  ["/blog/:slug", "Post", "observed", "detail", [["happy", "A post opens", P], ["failure", "Failure", M], ["access", "A missing post is a 404", P]]],
  ["/docs", "Docs", "observed", "static", [["happy", "Docs open", P]]],
  ["/docs/quickstart", "Quickstart", "observed", "static", [["happy", "Quickstart opens", P]]],
  ["/docs/api", "API reference", "source-only", "static", [["happy", "Happy", M]]],
  ["/login", "Log in", "observed", "form", [["happy", "Logging in opens the dashboard", P], ["boundary", "Boundary", M], ["invalid", "A wrong password is rejected", P], ["failure", "A server error is shown", P], ["recovery", "A magic link is sent instead", P]]],
  ["/login/reset", "Reset password", "source-only", "form", [["happy", "Happy", M], ["boundary", "Boundary", M], ["invalid", "Invalid", M], ["failure", "Failure", M], ["recovery", "Recovery", M]]],
  ["/changelog", "Changelog", "observed", "static", [["happy", "Changelog opens", P]]],
  ["/legal/terms", "Terms", "source-only", "static", [["happy", "Happy", M]]],
];

// Behaviors, listed in a page's Details: [path, id, title, trigger, unseen,
// titles of the tests that exercise it]. Project mixes every status;
// Onboarding has a long list
const BEHAVIORS = [
  ["/dashboard/projects/:id", "project.autosave", "Autosaves the name while typing", "Typing in the name pauses for 800 ms", true, ["Renaming saves", "Save error keeps the edit"]],
  ["/dashboard/projects/:id", "project.retry", "Retries a failed load twice", "The project request fails with a 5xx", true, ["Load error is shown", "Timeout offers a retry"]],
  ["/dashboard/projects/:id", "project.expiry", "Sends an expired session to log in", "Any request returns 401", true, ["Signed out is sent to log in"]],
  ["/dashboard/projects/:id", "project.poll", "Polls run status every 10 s", "A run is in progress", true, []],
  ["/dashboard/projects/:id", "project.optimistic", "Shows a rename before the server confirms", "Saving a new name", false, ["Renaming saves", "Viewer cannot rename"]],
  ["/settings", "settings.blur-save", "Saves each field when it loses focus", "Leaving an edited field", true, ["Profile saves", "A save error is shown"]],
  ["/settings", "settings.unsaved", "Warns before leaving with unsaved changes", "Leaving the page with edits", false, ["Retry after a failed save works"]],
  ["/signup", "signup.keep-form", "Keeps the form after a failed submit", "Submitting gets a server error", false, ["A server error is shown"]],
  ...[
    ["step", "Remembers the current step", "Reloading mid-way", ["Skipping keeps the draft"]],
    ["name-draft", "Saves the workspace name as you type", "Typing a name", ["Skipping keeps the draft"]],
    ["create-retry", "Retries creating the workspace", "Creating gets a 5xx", []],
    ["session", "Refreshes the session mid-flow", "The session nears expiry", []],
    ["leave", "Warns before leaving", "Closing the tab mid-way", []],
    ["prefill", "Prefills the name from the email domain", "Arriving from sign up", ["Finishing opens the dashboard"]],
    ["invite-poll", "Polls until the invite lands", "Waiting on a teammate", []],
    ["avatar", "Rolls back a failed avatar upload", "The upload fails", []],
    ["funnel", "Records the funnel step", "Each step completes", []],
  ].map(([id, title, trigger, linked]) => ["/onboarding", `onboarding.${id}`, title, trigger, true, linked]),
];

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

// Why a written test did not run: saving was off, its path needs a real
// record, or its journey has no session
function notRun(role, path, writes) {
  const why = writes ? "writes" : path.includes(":") ? "pattern" : "session";
  return { notRun: why, reason: NOT_RUN[why](why === "pattern" ? patternThing(path) : roleLabel({ name: role })) };
}
const SAVE = { click: { role: "button", name: "Save" } }, SAVED = { visible: { text: "Saved" } };
function test(role, page, i, [kind, title, status, custom], outsider) {
  const id = `${page.path.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home"}.${kind}.${i}`;
  const base = { id: status === M ? `missing:${role}:${page.path}:${kind}` : `test:${role}:${id}`, role, type: "test", page: page.id, path: page.path, test: status === M ? null : id, kind, label: title, ...(custom ? { customLabel: custom } : {}) };
  if (status === M) return { ...base, label: pendingTitle({ kind, type: page.pageType, outsider }), source: "rubric", status, reason: pendingSentence({ kind, type: page.pageType, outsider }), steps: [], expect: [], broken: null, evidence: [] };
  const ran = status === P || status === F, writes = kind === "happy";
  // A failure-kind test that broke stopped at its click; any other broke at
  // its last check
  const atStep = status === F && kind === "failure";
  const steps = [{ text: `Go to ${page.path}`, screenshot: ran ? `shots/${id}-1.png` : null }, { text: "Click Save", screenshot: ran ? `shots/${id}-2.png` : null }];
  const expect = [{ text: plainExpect({ url: page.path }), held: ran && !atStep ? true : null }, { text: plainExpect(SAVED), held: ran && !atStep ? status === P : null }];
  let broken = null;
  if (atStep) {
    const raw = "locator.click: Timeout 10000ms exceeded.";
    broken = { step: 2, expect: null, saw: plainStepError(SAVE, new Error(raw)), raw };
  } else if (status === F) {
    broken = { step: null, expect: plainExpect(SAVED), saw: plainCheck(SAVED, "Nothing matched"), raw: "Nothing matched" };
    Object.assign(expect[1], { saw: broken.saw, raw: broken.raw });
  }
  return { ...base, source: i % 3 === 2 ? "user" : "generated", writes, status, reason: null, ...(status === N ? notRun(role, page.path, writes) : {}),
    steps, expect, broken, evidence: [{ kind: "source", file: `src${page.path}.tsx`, line: 30 + i }] };
}
const FLOWS = [
  ["/", "/pricing", "Pricing"], ["/", "/signup", "Get started"], ["/", "/login", "Log in"], ["/", "/blog", "Blog"],
  ["/", "/docs", "Docs"], ["/", "/changelog", "Changelog"], ["/pricing", "/signup", "Start trial"],
  ["/signup", "/signup/verify", "Continue"], ["/signup/verify", "/onboarding", "Verify"],
  ["/onboarding", "/dashboard", "Finish"], ["/login", "/dashboard", "Sign in"],
  ["/dashboard", "/dashboard/projects", "Projects"], ["/dashboard/projects", "/dashboard/projects/:id", "Open project"],
  ["/dashboard", "/dashboard/team", "Team"], ["/dashboard", "/settings", "Settings"],
  ["/settings", "/settings/security", "Security"], ["/settings", "/settings/notifications", "Notifications"],
  ["/blog", "/blog/:slug", "Read post"], ["/docs", "/docs/quickstart", "Quickstart"],
  ["/dashboard/projects/:id", "/dashboard", "Back"], ["/blog/:slug", "/signup", "Try it"],
];

export function sampleGraph({ roles = ["member", "guest"] } = {}) {
  const nodes = [];
  const edges = [];
  for (const role of roles) {
    const guest = role === "guest";
    for (const [path, label, status, type, tests] of PAGES) {
      const signedIn = /^\/(dashboard|settings|onboarding)/.test(path);
      const s = guest && signedIn ? "blocked" : status;
      // A guest turned away from a signed-in page owes only its access leaf
      const outsider = guest && signedIn;
      const page = { id: `p:${role}:${path}`, role, type: "page", path, label, status: s, reason: s === "blocked" ? "Sign-in gate" : null,
        pageType: type, gated: signedIn, required: outsider ? ["access"] : [...new Set(tests.map(([k]) => k))].filter((k) => k !== "custom"), waived: {},
        evidence: [{ kind: "source", file: `src/routes${path === "/" ? "/index" : path}.tsx`, line: 12 }, ...(s === "observed" ? [{ kind: "browser", url: `http://localhost:5175${path}`, screenshot: `shots/${role}${path.replace(/\W+/g, "-")}.png` }] : [])] };
      const change = lastChange(path);
      if (change) page.lastChange = change;
      nodes.push(page);
      const own = outsider ? [path === "/dashboard" ? ["access", "Signed out is sent to log in", P] : ["access", "Access", M]] : tests;
      const leaves = own.map((spec, i) => test(role, page, i, spec, outsider));
      nodes.push(...leaves);
      for (const l of leaves) l.behaviors = [];
      for (const [at, id, title, trigger, unseen, linked] of BEHAVIORS) {
        if (at !== path) continue;
        const bid = `behavior:${role}:${id}`, by = leaves.filter((l) => linked.includes(l.label));
        if (!outsider && by.length !== linked.length) throw new Error(`sample: ${id} links a test that is not on ${path}`);
        for (const l of by) l.behaviors.push(bid);
        const status = by.some((l) => l.status === F) ? "failed" : by.some((l) => l.status === P) ? "proven" : "untested";
        nodes.push({ id: bid, type: "behavior", role, page: page.id, path, behavior: id, title, label: title, trigger, unseen, source: "generated", status, tests: by.map((l) => l.id),
          evidence: [{ kind: "source", file: `src${path.replace(/:/g, "")}/use-${id.split(".")[1]}.ts`, line: 14 }] });
      }
    }
    const has = (p) => nodes.some((n) => n.role === role && n.path === p && n.type === "page" && n.status === "observed");
    for (const [from, to, action] of FLOWS) if (has(from) && has(to)) edges.push({ from: `p:${role}:${from}`, to: `p:${role}:${to}`, role, action, status: "observed", evidence: [] });
  }
  return {
    version: 1, name: "sample-app", generatedAt: "2026-12-04T00:00:00.000Z",
    source: { root: "sample-app", webRoot: "src", filesScanned: 120 }, baseUrl: "http://localhost:5175/",
    roles: roles.map((name) => ({ name, kind: "account", user: roleUser({ name }), state: roleState({ name }), label: roleLabel({ name }), status: "observed", reason: name === "guest" ? "Signed-in pages are gated" : null, capped: false })),
    nodes, edges, testProblems: [],
  };
}
