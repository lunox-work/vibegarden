// Builds flow.json: one journey per role. Pages come from the source scan
// and are marked observed where a browser reached them; tests hang on
// their page as leaves, with a missing leaf for every kind the rubric needs
// and nothing covers; behaviors take their result from their tests.
// The graph keeps every observed edge; the viewer picks a display tree
import { createHash } from "node:crypto";
import { KINDS, RESULT_ORDER, pendingSentence, pendingTitle, requiredKinds } from "./tests/rubric.mjs";
import { NOT_RUN, roleLabel, roleState, roleUser } from "./tests/plain.mjs";
import { routeMatcher } from "./routes/paths.mjs";

const idFor = (role, path) => `route:${role}:${createHash("sha1").update(path).digest("hex").slice(0, 12)}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };

// A page's name from its path: / is Home, /settings/billing is Billing,
// and a pattern is named by what it shows: /projects/:id is Project
const words = (s) => s.replace(/[-_.]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();
const singular = (s) => (/ies$/i.test(s) ? s.replace(/ies$/i, "y") : /(?:ss|us|is)$/i.test(s) ? s : s.replace(/s$/i, ""));
export function title(path) {
  const parts = path.split("/").filter(Boolean);
  if (!parts.length) return "Home";
  const last = parts.at(-1);
  if (!last.startsWith(":")) return words(last);
  const named = parts.slice(0, -1).reverse().find((p) => !p.startsWith(":"));
  // A short segment (/f/:folderId) says less than the parameter's own name
  const param = last.replace(/^:|\*$/g, "").replace(/(?<=[a-z])_?Id$/, "").replace(/([a-z])([A-Z])/g, "$1 $2");
  return named && named.length > 2 ? words(singular(named)) : words(param);
}

// A concrete path belongs to its own route, else to the first pattern it
// matches, a catch-all last
export function routeResolver(routes = []) {
  const patterns = routes.filter((r) => r.path.includes(":")).sort((a, b) => Number(a.path.includes("*")) - Number(b.path.includes("*"))).map((r) => [r.path, routeMatcher(r.path)]);
  return (path) => routes.find((r) => r.path === path)?.path ?? patterns.find(([, re]) => re.test(path))?.[0] ?? path;
}

export function buildGraph({ repoName, scan, configRoles = [], runs = [], baseUrl = null, testSet = null, testResults = [], repoTests = null, out = null, full = Boolean(baseUrl), lastChanges = null, behindChanges = null }) {
  const routeFor = routeResolver(scan.routes);
  const configured = new Map(configRoles.map((r) => [r.name, r]));
  // A test in the repository that signs in needs the member journey, even
  // when the scan found no sign-in code
  const repoRoles = (repoTests?.placed ?? []).map((t) => t.role);
  const roles = [...new Set([...scan.roles.map((r) => r.name), ...configured.keys(), ...repoRoles])].map((name) => {
    const run = runs.find((r) => r.role === name);
    const config = configured.get(name);
    const kind = scan.roles.find((r) => r.name === name)?.kind ?? "account";
    // A context journey (owner, collaborator) counts only once its
    // verification text was seen on one of its start paths
    // Without an app to open (the first output, or a run without vibegarden test) no journey was
    // tried: it is found in the code, like its pages, not stopped
    const reason = run ? (kind === "context" && !run.verified ? "Verification text was not found on its start paths" : (run.errors.length ? run.errors[0] : null)) :
      !baseUrl ? null :
      name !== "guest" && !config?.storageState ? "Authentication state needed" :
      kind === "context" ? "Start path and verification text needed" : "Browser run unavailable";
    const named = { name, kind, user: config?.user, label: config?.label };
    return { name, kind, user: roleUser(named), state: roleState(named), label: roleLabel(named), status: run ? ((kind !== "context" || run.verified) && run.nodes.some((n) => !n.gate || name === "guest") ? "observed" : "blocked") : baseUrl ? "blocked" : "source-only", reason, capped: run?.capped ?? false };
  });
  const nodes = new Map();
  const edges = [];
  // Headings the crawl saw, per page: concrete path → heading
  const headings = new Map();
  for (const role of roles) {
    const run = runs.find((r) => r.role === role.name);
    for (const route of scan.routes) {
      const attempt = run?.attempted?.[route.path];
      const status = attempt?.gate || (baseUrl && role.status === "blocked") ? "blocked" : "source-only";
      const id = idFor(role.name, route.path);
      const lastChange = lastChanges?.get(route.path), behind = behindChanges?.get(route.path);
      nodes.set(id, { id, role: role.name, type: "page", path: route.path, label: title(route.path), status, evidence: route.evidence.map((e) => ({ ...e, kind: "source" })), reason: attempt?.gate ? "Sign-in gate" : (status === "blocked" ? role.reason : attempt?.error ?? null), ...(lastChange ? { lastChange } : {}), ...(behind ? { behind } : {}) });
    }
    for (const observed of run?.nodes ?? []) {
      const normalized = routeFor(observed.path);
      const routeId = idFor(role.name, normalized);
      const candidate = nodes.get(routeId);
      // Interface states and the sign-in gate stay in the run for the agent
      // to read; the tree's leaves are tests now
      if (observed.gate || observed.type !== "page" || nodes.has(observed.id)) continue;
      if (candidate) {
        candidate.status = "observed";
        if (observed.label !== observed.path) (headings.get(candidate) ?? headings.set(candidate, new Map()).get(candidate)).set(observed.path, observed.label);
        candidate.evidence.push(...observed.evidence);
      } else {
        nodes.set(observed.id, { ...observed, path: normalized, status: "observed" });
      }
    }
    // A visited address the app moved elsewhere was seen working; a Redirect
    // edge leads on to the page it lands on
    for (const [path, attempt] of Object.entries(run?.attempted ?? {})) {
      const page = nodes.get(idFor(role.name, routeFor(path)));
      if (!page || attempt.gate || attempt.error || !attempt.actualPath || page.status === "observed") continue;
      const landed = nodes.get(idFor(role.name, routeFor(attempt.actualPath)));
      if (!landed || landed === page) continue;
      Object.assign(page, { status: "observed", reason: `Redirects to ${attempt.actualPath}` });
      edges.push({ from: page.id, to: landed.id, role: role.name, action: "Redirect", status: "observed", evidence: [{ kind: "browser", url: path }] });
    }
    // A page takes the heading the crawl saw. Home keeps its name, and a
    // pattern page takes a heading only when two or more of its concrete
    // pages were seen and all share it; one record's title ("Website
    // refresh") would name every project after that one
    for (const [page, seen] of headings) {
      if (page.role !== role.name || page.path === "/") continue;
      const names = new Set(seen.values());
      if (names.size === 1 && (!page.path.includes(":") || seen.size >= 2)) page.label = [...names][0];
    }
    // A heading several pages share (a section title, the app's name) tells
    // them apart from nothing; those pages are named by their address instead
    const byLabel = new Map();
    for (const node of nodes.values()) {
      if (node.role !== role.name || node.type !== "page") continue;
      const key = node.label.trim().toLowerCase();
      byLabel.set(key, [...(byLabel.get(key) ?? []), node]);
    }
    for (const shared of byLabel.values()) if (shared.length > 1) for (const node of shared) node.label = title(node.path);
    for (const edge of run?.edges ?? []) {
      const observedFrom = run.nodes.find((n) => n.id === edge.from);
      const observedTo = run.nodes.find((n) => n.id === edge.to);
      const from = nodes.has(edge.from) ? edge.from : idFor(role.name, routeFor(observedFrom?.path ?? "/"));
      const to = edge.to && nodes.has(edge.to) ? edge.to : idFor(role.name, routeFor(observedTo?.path ?? edge.targetPath ?? "/"));
      if (!nodes.has(from) || !nodes.has(to) || from === to) continue;
      const duplicate = edges.some((e) => e.from === from && e.to === to && e.action === edge.action);
      if (!duplicate) edges.push({ from, to, role: role.name, action: edge.action, status: edge.status, evidence: edge.evidence });
    }
  }
  const testProblems = addTests({ nodes, roles, runs, routeFor, testSet, testResults, repoTests, baseUrl });
  const repo = repoTests ? { files: repoTests.files, placed: repoTests.placed.length, unplaced: repoTests.unplaced.map(({ file, line, path, title, reason }) => ({ file, line, title: [...path, title].join(" › "), reason })), problems: repoTests.problems, reports: repoTests.reports } : null;
  return { version: 1, name: repoName, generatedAt: new Date().toISOString(), source: { root: repoName, app: scan.app ?? scan.webRoot ?? "", frameworks: scan.frameworks ?? [], guessed: scan.guessed ?? false, filesScanned: scan.filesScanned }, baseUrl, out, run: { full }, roles, nodes: [...nodes.values()], edges, testProblems, ...(repo ? { repoTests: repo } : {}) };
}


// Leaves: each page's tests in its journey, plus a missing leaf for every
// kind the rubric requires and no test covers
function addTests({ nodes, roles, runs, routeFor, testSet, testResults, repoTests, baseUrl }) {
  const problems = [...(testSet?.problems ?? [])];
  const settings = testSet?.pages ?? {};
  const results = new Map(testResults.map((r) => [r.id, r]));
  const pagesOf = (role) => [...nodes.values()].filter((n) => n.type === "page" && n.role === role);
  const crawlGate = (role, path) => !!runs.find((r) => r.role === role)?.attempted?.[path]?.gate;
  // A test on a path the scan never found sits on the page whose path is
  // its longest prefix, as orphan pages do
  const pageFor = (role, path) => {
    const own = pagesOf(role), exact = own.find((n) => n.path === routeFor(path));
    if (exact) return { page: exact, exact: true };
    const prefix = own.filter((n) => n.path === "/" || path.startsWith(n.path + "/")).sort((a, b) => b.path.length - a.path.length)[0];
    return { page: prefix ?? null, exact: false };
  };
  // A test can reach a concrete address the crawl skipped. Keep the browser
  // evidence on its known page without inventing a transition or changing a gate.
  const origin = baseUrl ? new URL(baseUrl).origin : null;
  function recordVisits(journey, visits) {
    if (!origin || (journey.kind === "context" && journey.status === "blocked")) return;
    const role = journey.name;
    for (const { path, status } of visits) {
      if (status >= 400 || !path?.startsWith("/") || path.startsWith("//")) continue;
      const url = new URL(path, origin);
      if (url.origin !== origin) continue;
      const known = routeFor(url.pathname.replace(/\/$/, "") || "/");
      const page = nodes.get(idFor(role, known));
      if (!page || crawlGate(role, known) || crawlGate(role, url.pathname)) continue;
      page.status = "observed";
      if (!page.reason?.startsWith("Redirects to ")) page.reason = null;
      if (!page.evidence.some((e) => e.kind === "browser" && e.url === url.href)) page.evidence.push({ kind: "browser", url: url.href });
    }
  }
  const byPage = new Map();
  for (const s of testSet?.tests ?? []) {
    const journey = roles.find((r) => r.name === s.role);
    if (!journey) { problems.push(`test ${s.id}: role ${s.role} has no journey; add it to the role config`); continue; }
    const r = results.get(s.id);
    recordVisits(journey, r?.visits ?? []);
    const { page, exact } = pageFor(s.role, s.page);
    if (!page) { problems.push(`test ${s.id}: no page in the ${s.role} journey for ${s.page}`); continue; }
    if (!exact) problems.push(`test ${s.id}: ${s.page} is not a known route; drawn on ${page.path}`);
    const node = {
      id: `test:${s.role}:${s.id}`, type: "test", role: s.role, page: page.id, path: s.page, test: s.id,
      kind: s.kind, label: s.title, ...(s.kind === "custom" ? { customLabel: s.label } : {}), source: s.source, writes: s.writes,
      status: r?.status ?? "not-run", reason: r ? r.reason : "Didn't run in this build", ...(r?.notRun ? { notRun: r.notRun } : {}),
      steps: r?.steps ?? [], expect: r?.expect ?? [], broken: r?.broken ?? null,
      clip: r?.clip ?? null, visits: r?.visits ?? [], flaky: r?.flaky ?? false,
      ...(r?.clipError ? { clipError: r.clipError } : {}),
      evidence: (s.evidence ?? []).map((e) => ({ kind: "source", ...e })),
      behaviors: (s.behaviors ?? []).map((b) => `behavior:${s.role}:${b}`),
    };
    if (!byPage.has(page.id)) byPage.set(page.id, []);
    byPage.get(page.id).push(node);
  }
  // The repository's own tests, on the pages they open or render. A result
  // comes only from a report already on disk; the rest are pending
  for (const t of repoTests?.placed ?? []) {
    const page = nodes.get(idFor(t.role, t.page));
    if (!page) continue;
    const title = [...t.path, t.title].join(" › "), r = t.result;
    const when = r?.at ? `From your test run on ${shortDate(r.at)}` : null;
    const node = {
      id: `repo:${t.file}:${title}`, type: "test", role: t.role, page: page.id, path: t.page, test: `${t.file}:${title}`,
      kind: null, label: t.title, fullTitle: title, source: "repo", runner: t.runner,
      status: r?.status ?? "not-run", reason: r ? when : NOT_RUN[t.skipped ? "skipped-in-code" : "not-run-yet"](), ...(r ? {} : { notRun: t.skipped ? "skipped-in-code" : "not-run-yet" }),
      ...(r ? { reported: { at: r.at, report: r.report } } : {}),
      steps: [], expect: [], broken: r?.status === "failed" ? { saw: `Failed in your test run on ${shortDate(r.at)}`, raw: r.error ?? null } : null,
      clip: null, visits: [], flaky: r?.flaky ?? false,
      evidence: [{ kind: "source", file: t.file, line: t.line }], behaviors: [],
    };
    if (!byPage.has(page.id)) byPage.set(page.id, []);
    byPage.get(page.id).push(node);
  }
  // Pending leaves for kinds no test covers come with the agent's suite;
  // a first run shows only tests that exist
  const rubricOn = !!testSet && (testSet.tests.length > 0 || Object.keys(testSet.pages ?? {}).length > 0);
  for (const role of roles) {
    for (const page of pagesOf(role.name)) {
      const set = settings[page.path] ?? {};
      const gated = !!set.gated || runs.some((r) => r.attempted?.[page.path]?.gate);
      const outsider = (gated && role.name === "guest") || crawlGate(role.name, page.path);
      const rubric = requiredKinds({ type: set.type ?? "static", outsider, waive: set.waive ?? {} });
      if (rubric.problem) problems.push(`${page.path}: ${rubric.problem}`);
      Object.assign(page, { pageType: rubric.type, gated, required: rubric.kinds, waived: rubric.waived });
      const leaves = byPage.get(page.id) ?? [];
      for (const kind of rubricOn ? rubric.kinds : []) {
        if (leaves.some((n) => n.kind === kind)) continue;
        leaves.push({ id: `missing:${role.name}:${page.path}:${kind}`, type: "test", role: role.name, page: page.id, path: page.path, test: null, kind, label: pendingTitle({ kind, type: rubric.type, outsider }), source: "rubric", status: "missing", reason: pendingSentence({ kind, type: rubric.type, outsider }), steps: [], expect: [], broken: null, clip: null, visits: [], flaky: false, evidence: [], behaviors: [] });
      }
      // Kind order, custom kinds by label, then the worst result first
      leaves.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (a.customLabel ?? "").localeCompare(b.customLabel ?? "") || RESULT_ORDER.indexOf(a.status) - RESULT_ORDER.indexOf(b.status));
      for (const n of leaves) nodes.set(n.id, n);
    }
  }
  addBehaviors({ nodes, roles, pageFor, behaviors: testSet?.behaviors ?? [], problems });
  return problems;
}

// Behaviors: every behavior on its page in each journey, with a result from
// the tests that exercise it there. Any failed: failed. Otherwise any
// passed: proven. Otherwise untested
function addBehaviors({ nodes, roles, pageFor, behaviors, problems }) {
  const said = new Set();
  const say = (p) => { if (!said.has(p)) { said.add(p); problems.push(p); } };
  for (const role of roles) {
    const leaves = [...nodes.values()].filter((n) => n.type === "test" && n.role === role.name);
    for (const b of behaviors) {
      const { page, exact } = pageFor(role.name, b.page);
      if (!page) { say(`behavior ${b.id}: no page for ${b.page}`); continue; }
      if (!exact) say(`behavior ${b.id}: ${b.page} is not a known route; drawn on ${page.path}`);
      const id = `behavior:${role.name}:${b.id}`;
      const linked = leaves.filter((n) => n.behaviors?.includes(id));
      const status = linked.some((n) => n.status === "failed") ? "failed" : linked.some((n) => n.status === "passed") ? "proven" : "untested";
      nodes.set(id, {
        id, type: "behavior", role: role.name, page: page.id, path: b.page, behavior: b.id, title: b.title, label: b.title,
        trigger: b.trigger, unseen: b.unseen, source: b.source, status, tests: linked.map((n) => n.id),
        evidence: b.evidence.map((e) => ({ kind: "source", ...e })),
      });
    }
  }
}
