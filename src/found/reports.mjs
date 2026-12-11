// Results the repository's own test runs left on disk. Nothing is run:
// a test with no result in a report stays pending. Reports are found where
// the runners' configs send them, and in the usual places; each is matched
// to tests by file and full title (describe path, then the test's title)
import { readFile, stat } from "node:fs/promises";
import { join, posix } from "node:path";
import ts from "typescript";

// Where reports usually land, relative to the app or the repository
// Runners colour their messages for a terminal; the report keeps the codes
const plainText = (text) => text.replace(/\u001b\[[0-9;]*m/g, "").trim();

const USUAL = [
  "test-results/results.json", "test-results/report.json", "playwright-report/results.json", "playwright-report/report.json",
  "test-results/junit.xml", "test-results/results.xml", "junit.xml", "reports/junit.xml", "test-report.json", "test-results.json",
  "vitest-report.json", "jest-results.json", "coverage/test-results.json",
];

// outputFile values in reporter settings: ["json", { outputFile }] in
// Playwright, outputFile: "x" or { json, junit } in Vitest
async function configuredOutputs(ctx) {
  const outputs = [];
  for (const config of ctx.files.filter((f) => /(?:^|\/)(?:playwright|vitest|vite|jest)\.config\.[cm]?[jt]s$/.test(f))) {
    const source = await ctx.parse(config);
    if (!source) continue;
    (function visit(node) {
      if (ts.isPropertyAssignment(node) && node.name.getText() === "outputFile") {
        const value = node.initializer;
        const add = (v) => (ts.isStringLiteral(v) || ts.isNoSubstitutionTemplateLiteral(v)) && outputs.push(posix.normalize(posix.join(posix.dirname(config), v.text)));
        if (ts.isObjectLiteralExpression(value)) value.properties.forEach((p) => ts.isPropertyAssignment(p) && add(p.initializer));
        else add(value);
      }
      ts.forEachChild(node, visit);
    })(source);
  }
  return outputs;
}

const norm = (title) => title.replace(/\s+/g, " ").trim();
const key = (file, titles) => `${file}\u0000${titles.map(norm).join("\u0001")}`;
const STATUS = { passed: "passed", expected: "passed", failed: "failed", unexpected: "failed", timedOut: "failed", interrupted: "failed", flaky: "flaky" };

// Playwright's JSON reporter: nested suites (the file, then describes) with
// specs, each spec's tests carrying a status per project
function playwrightJson(data, add) {
  const at = data.stats?.startTime ?? null;
  (function walk(suite, titles, file) {
    const ownFile = suite.file ?? file;
    const path = suite.file && suite.title === suite.file ? titles : suite.title && suite.title !== ownFile ? [...titles, suite.title] : titles;
    for (const spec of suite.specs ?? []) {
      const statuses = (spec.tests ?? []).map((t) => t.status);
      const status = statuses.includes("unexpected") ? "failed" : statuses.includes("flaky") ? "flaky" : statuses.includes("expected") ? "passed" : null;
      const error = (spec.tests ?? []).flatMap((t) => t.results ?? []).map((r) => r.error?.message ?? r.errors?.[0]?.message).find(Boolean) ?? null;
      if (status) add(spec.file ?? ownFile, [...path, spec.title], status, at, error);
    }
    for (const child of suite.suites ?? []) walk(child, path, ownFile);
  })({ suites: data.suites }, [], null);
}

// Vitest's and Jest's JSON: testResults[] per file, assertionResults[] per test
function jestJson(data, add) {
  const at = data.startTime ? new Date(data.startTime).toISOString() : null;
  for (const file of data.testResults ?? []) {
    for (const a of file.assertionResults ?? []) {
      const status = STATUS[a.status];
      if (status) add(file.name ?? file.testFilePath, [...(a.ancestorTitles ?? []), a.title], status, at, a.failureMessages?.[0] ?? null);
    }
  }
}

// JUnit XML: <testsuite name|file> holding <testcase name classname>, with
// <failure>/<error>/<skipped> inside. Titles may join the describe path with
// " › " (Playwright) or " > " (Vitest)
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]?.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") ?? null;
function junit(xml, add) {
  for (const suite of xml.matchAll(/<testsuite\b([^>]*)>([\s\S]*?)<\/testsuite>/g)) {
    const suiteFile = attr(suite[1], "file") ?? attr(suite[1], "name");
    const at = attr(suite[1], "timestamp");
    for (const tc of suite[2].matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
      const body = tc[2] ?? "";
      if (/<skipped\b/.test(body)) continue;
      const failed = /<(?:failure|error)\b/.test(body);
      const titles = (attr(tc[1], "name") ?? "").split(/ › | > /);
      const message = failed ? attr(body.match(/<(?:failure|error)\b[^>]*>/)?.[0] ?? "", "message") : null;
      add(attr(tc[1], "file") ?? suiteFile ?? attr(tc[1], "classname"), titles, failed ? "failed" : "passed", at, message);
    }
  }
}

// Results keyed by file and title. A report's file paths can be absolute,
// relative to the repository, or relative to a test folder, so a test
// matches by the longest file suffix it shares with a report entry
// Where reports may be, from the repository root: the runners' configured
// output files, then the usual places, in the app and at the root
export async function reportPaths(ctx, prefix = "") {
  return [...new Set([...(await configuredOutputs(ctx)).map((f) => prefix + f), ...USUAL.map((f) => prefix + f), ...(prefix ? USUAL : [])])].sort();
}

export async function readReports(repo, ctx, prefix = "") {
  const candidates = await reportPaths(ctx, prefix);
  const results = [], read = [], problems = [];
  for (const rel of candidates) {
    const path = join(repo, rel);
    let content;
    try { content = await readFile(path, "utf8"); } catch { continue; }
    const mtime = (await stat(path)).mtime.toISOString();
    const add = (file, titles, status, at, error) => file && results.push({ file: file.replace(/\\/g, "/"), titles, status, at: at ?? mtime, error: error ? plainText(error) : null, report: rel });
    try {
      if (rel.endsWith(".xml")) junit(content, add);
      else {
        const data = JSON.parse(content);
        if (Array.isArray(data.suites) && data.config) playwrightJson(data, add);
        else if (Array.isArray(data.testResults)) jestJson(data, add);
        else { problems.push(`${rel}: not a test report we can read`); continue; }
      }
      read.push(rel);
    } catch (error) { problems.push(`${rel}: ${error.message.split("\n")[0]}`); }
  }
  // file suffixes → result, by full title
  const byTitle = new Map();
  for (const r of results) {
    const k = r.titles.map(norm).join("\u0001");
    byTitle.set(k, [...(byTitle.get(k) ?? []), r]);
  }
  const resultFor = (file, titles) => {
    const options = byTitle.get(titles.map(norm).join("\u0001")) ?? [];
    let best = null, bestLength = 0;
    for (const r of options) {
      const a = file.split("/"), b = r.file.split("/");
      let n = 0;
      while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
      if (n > bestLength) { best = r; bestLength = n; }
    }
    return best;
  };
  return { resultFor, read, problems, key };
}
