// The repository's own tests, for the first output: found (discover.mjs),
// put on pages (place.mjs), with results from reports already on disk
// (reports.mjs). Nothing here runs a test. The engine runs the three stages
// one at a time so the garden shows each as it lands; findTests runs them all
import { discoverTests } from "./discover.mjs";
import { placeTests } from "./place.mjs";
import { readReports, reportPaths } from "./reports.mjs";

export { reportPaths };

export const RUNNER_NAMES = { playwright: "Playwright", cypress: "Cypress", unit: "Vitest or Jest" };

const prefixOf = (scan) => (scan.app ? `${scan.app}/` : "");

// Stage one: the test files and the tests in them
export async function discoverStage(scan) {
  return discoverTests(scan.ctx);
}

// Stage two: each test on a page, or the reason it is on none. Results come
// later, so every test is pending here
export async function placeStage(scan, discovered) {
  const prefix = prefixOf(scan);
  const { placed, unplaced } = await placeTests(scan.ctx, discovered.files, scan.routes, prefix);
  return {
    placed, unplaced, files: discovered.files.length, reports: [],
    problems: discovered.problems.map((p) => ({ ...p, file: prefix + p.file })),
  };
}

// Stage three: results from the reports on disk, onto stage two's tests
// (always stage two's, so a report read again never adds to an older read)
export async function resultsStage(repo, scan, found) {
  const reports = await readReports(repo, scan.ctx, prefixOf(scan));
  const withResult = (t) => {
    const r = reports.resultFor(t.file, [...t.path, t.title]);
    return r ? { ...t, result: { status: r.status === "flaky" ? "passed" : r.status, flaky: r.status === "flaky", at: r.at, error: r.error, report: r.report } } : t;
  };
  return {
    ...found,
    placed: found.placed.map(withResult),
    unplaced: found.unplaced.map(withResult),
    problems: [...found.problems, ...reports.problems.map((reason) => ({ file: null, line: null, reason }))],
    reports: reports.read,
  };
}

export async function findTests(repo, scan) {
  const discovered = await discoverStage(scan);
  return resultsStage(repo, scan, await placeStage(scan, discovered));
}
