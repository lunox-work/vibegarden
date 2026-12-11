// The last full CLI run, for the live garden and for a CLI run without the
// browser (a bare `vibegarden`), which would otherwise write over it. The engine reads the code and
// the repository's reports; the agent's suite only gets results from a
// browser run. Without this a live page shows every one of those tests as
// pending even right after a run that passed them.
//
// What carries over, from the output folder's flow.json and run history:
// - a test's result, only while its steps and checks hash the same as in
//   that run (otherwise it is pending: "Changed since your last run");
// - the journeys it had, and pages that run opened, journeys it got into or was stopped at, and the
//   transitions it saw, wherever the same page is still in the code.
// Each carried result says so: "From your last run on 8 Dec".
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fingerprint } from "./history.mjs";
import { NOT_RUN } from "./tests/plain.mjs";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso) => { const d = new Date(iso); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
// Why a bare `vibegarden` run is partial when it carried the last run over
export const keptReason = (last) => `This run read the code and existing test reports, and kept what the browser saw in your last run on ${shortDate(last.at)}.`;
const readJson = (path) => readFile(path, "utf8").then(JSON.parse, () => null);

export async function readLastRun(out) {
  if (!out) return null;
  const [graph, history] = await Promise.all([readJson(join(out, "flow.json")), readJson(join(out, "history", "history.json"))]);
  if (!graph?.nodes || !history?.tests) return null;
  const at = history.runs?.at(-1)?.at ?? graph.generatedAt;
  return { graph, history, at };
}

// Journeys the run was given with --config (a saved sign-in such as "New
// account"), which a dev host never is; without them their tests have no
// journey to sit on. Names and labels only: the sign-ins stay with the CLI
export function lastRoles(last, configRoles = []) {
  if (!last?.graph.roles) return configRoles;
  const named = new Set(configRoles.map((r) => r.name));
  return [...configRoles, ...last.graph.roles.filter((r) => !named.has(r.name)).map(({ name, user, state }) => ({ name, user, label: state }))];
}

// Results for the suite's tests, in buildGraph's testResults shape
export function lastResults(last, testSet) {
  if (!last || !testSet?.tests?.length) return [];
  const nodes = new Map(last.graph.nodes.filter((n) => n.type === "test").map((n) => [n.id, n]));
  const when = `From your last run on ${shortDate(last.at)}`;
  const results = [];
  for (const test of testSet.tests) {
    const node = nodes.get(`test:${test.role}:${test.id}`);
    const version = last.history.tests[`${test.role}:${test.id}`]?.versions?.at(-1);
    if (!node || !version?.fingerprint || !["passed", "failed"].includes(node.status)) continue;
    const same = version.fingerprint.steps === fingerprint(test.steps) && version.fingerprint.checks === fingerprint(test.expect);
    if (!same) { results.push({ id: test.id, status: "not-run", reason: NOT_RUN["edited-since-run"](), notRun: "edited-since-run" }); continue; }
    const { status, steps, expect, broken, clip, visits, flaky, clipError } = node;
    results.push({ id: test.id, status, reason: when, steps, expect, broken, clip, visits, flaky, ...(clipError ? { clipError } : {}) });
  }
  return results;
}

// Pages, journeys and transitions the last run saw, onto a fresh graph
export function carryBrowser(graph, last) {
  if (!last) return graph;
  const before = new Map(last.graph.nodes.filter((n) => n.type === "page").map((n) => [n.id, n]));
  for (const page of graph.nodes) {
    if (page.type !== "page") continue;
    const seen = before.get(page.id);
    if (!seen || seen.status === "source-only") continue;
    page.status = seen.status;
    page.reason = seen.reason ?? null;
    page.evidence = [...page.evidence.filter((e) => e.kind !== "browser"), ...seen.evidence.filter((e) => e.kind === "browser")];
    // The name a run gives a page can come from the heading it saw
    if (seen.label) page.label = seen.label;
  }
  const roles = new Map(last.graph.roles.map((r) => [r.name, r]));
  for (const role of graph.roles) {
    const seen = roles.get(role.name);
    if (seen && seen.status !== "source-only") Object.assign(role, { status: seen.status, reason: seen.reason ?? null, capped: seen.capped ?? false });
  }
  const ids = new Set(graph.nodes.map((n) => n.id));
  const edges = new Set(graph.edges.map((e) => `${e.from}>${e.to}>${e.action ?? ""}`));
  for (const e of last.graph.edges) {
    if (e.status !== "observed" || !ids.has(e.from) || !ids.has(e.to) || edges.has(`${e.from}>${e.to}>${e.action ?? ""}`)) continue;
    graph.edges.push(e);
  }
  // An edited test points at how it did before ("Last tested in run 4. It worked.")
  for (const test of graph.nodes) {
    if (test.type !== "test" || test.notRun !== "edited-since-run") continue;
    const version = last.history.tests[`${test.role}:${test.test}`]?.versions?.at(-1);
    if (version) test.lastRun = { n: version.lastRun ?? version.n, status: version.status };
  }
  if (!graph.baseUrl && last.graph.baseUrl) graph.baseUrl = last.graph.baseUrl;
  graph.lastRun = { at: last.at };
  return graph;
}
