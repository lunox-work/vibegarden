// The COVERAGE.md report: failures first, then a kind table per journey,
// behaviors, what did not run and why, then journeys, unvisited routes and
// browser errors. It reads the graph buildGraph returns
import { KINDS, RESULT_ORDER } from "./tests/rubric.mjs";
import { NOT_RUN_FIX } from "./tests/plain.mjs";
import { FRAMEWORK_NAMES } from "./routes/index.mjs";

const CHANGE_NAMES = {
  "check-changed": "Check changed", broke: "Broke", fixed: "Fixed", edited: "Edited",
  new: "New", written: "Written", removed: "Removed",
};

// name: how a changed test is named. COVERAGE.md keeps the label; the
// CLI's summary names it as the garden does
export function changesLines(graph, { name = (change) => change.label } = {}) {
  const { run, changes = [] } = graph;
  if (!run || !Object.hasOwn(run, "comparedWith")) return ["No saved comparison yet."];
  if (!run.full) return ["Only part of the app ran, so nothing was compared.", ...(run.reason ? [run.reason] : [])];
  if (run.comparedWith === null) return ["First full run."];
  if (!changes.length) return ["Nothing changed since your last prompt."];
  const lines = ["Since your last prompt:"];
  const journeys = new Map((graph.roles ?? []).map((r) => [r.name, r.label ?? r.name]));
  for (const [kind, word] of Object.entries(CHANGE_NAMES)) {
    for (const change of changes.filter((entry) => entry.kind === kind)) {
      const note = change.checkRestored ? " · check put back as it was" : "";
      lines.push(`  - ${word} · ${name(change)} · ${change.page} · ${journeys.get(change.role) ?? change.role}${note}`);
    }
  }
  return lines;
}

export function coverageMarkdown(graph, scan, runs) {
  const lines = [`# Vibegarden coverage: ${graph.name}`, ""];
  if (graph.run && Object.hasOwn(graph.run, "comparedWith")) {
    const entries = changesLines(graph).filter((line) => line !== "Since your last prompt:").map((line) => line.trimStart());
    lines.push("## Since the last run", "", ...entries, "");
  } else if (graph.run?.full === false) lines.push("Partial run.", "");
  const src = graph.source ?? {};
  const pagesFrom = src.guessed ? "Pages guessed from paths in the code" : src.frameworks?.length ? `Pages read from ${src.frameworks.map((f) => FRAMEWORK_NAMES[f] ?? f).join(", ")}` : null;
  lines.push(`Generated: ${graph.generatedAt}`, "", `${scan.filesScanned} source files scanned${src.app ? ` in ${src.app}` : ""} · ${scan.routes.length} routes · ${graph.edges.filter((e) => e.status === "observed").length} observed transitions.${pagesFrom ? ` ${pagesFrom}.` : ""}`, "");
  lines.push(...testCoverage(graph));
  // What the writes guard stopped while pages were opened, and the hosts it
  // doesn't cover
  const guard = graph.guard ?? {};
  if (guard.uncovered?.length || guard.crawlStopped?.length) {
    lines.push("## Saves", "");
    if (guard.uncovered?.length) {
      const hosts = guard.uncovered;
      lines.push(`This app sent saves to ${hosts.length === 1 ? hosts[0] : `${hosts.slice(0, -1).join(", ")} and ${hosts.at(-1)}`}, which the guard doesn't cover. Add ${hosts.length === 1 ? "it" : "them"} to settings.writeHosts in the test file.`, "");
    }
    if (guard.crawlStopped?.length) lines.push(`Opening pages, the guard stopped ${guard.crawlStopped.length} ${guard.crawlStopped.length === 1 ? "save" : "saves"}:`, "", ...guard.crawlStopped.map((t) => `- ${t}`), "");
  }
  lines.push("## Journeys", "");
  for (const role of graph.roles) {
    const ns = graph.nodes.filter((n) => n.role === role.name);
    const observed = ns.filter((n) => n.status === "observed").length;
    const sourceOnly = ns.filter((n) => n.status === "source-only").length;
    const blocked = ns.filter((n) => n.status === "blocked").length;
    lines.push(`- **${role.name}: ${role.status}** — ${observed} observed nodes, ${sourceOnly} source-only, ${blocked} blocked.${role.reason ? ` ${role.reason}.` : ""}${role.capped ? " Crawl limit reached." : ""}`);
  }
  lines.push("", "## Unvisited and blocked routes", "");
  const missing = graph.nodes.filter((n) => n.type === "page" && n.status !== "observed");
  if (!missing.length) lines.push("None among discovered source routes.");
  else for (const n of missing) lines.push(`- ${n.role} · \`${n.path}\` · ${n.status}${n.reason ? ` — ${n.reason}` : ""}`);
  const errors = runs.flatMap((r) => r.errors);
  if (errors.length) lines.push("", "## Browser errors", "", ...errors.map((e) => `- ${e}`));
  lines.push("", "## Interpretation", "", "Source-only nodes are possibilities found in code. A browser-observed node proves that a page or state rendered in this run; it does not prove that every behavior on it works. A visible link is not an observed transition until clicked. Routes behind missing authentication or seed data stay blocked. A passed test proves only what its expectations check. This report does not claim complete app coverage.", "");
  return lines.join("\n");
}

const MARK = { failed: "✗", missing: "—", "not-run": "○", passed: "✓" };

// Failures first, then a kind table per journey, then what did not run and why
// The repository's own tests: how many were found and placed, the ones on
// no page and why, files that couldn't be read, and the reports read
function repoCoverage(graph) {
  const r = graph.repoTests;
  if (!r) return [];
  const lines = ["", "## Tests in your code", "", `${r.placed + r.unplaced.length} tests in ${r.files} files · ${r.placed} on a page · ${r.unplaced.length} not tied to a page.`];
  lines.push(r.reports.length ? `Results from: ${r.reports.join(" · ")}` : "Results from: no test report found, so every test is pending.");
  if (r.unplaced.length) {
    lines.push("", "Not tied to a page:");
    for (const u of r.unplaced) lines.push(`- \`${u.file}:${u.line}\` ${u.title} — ${u.reason}`);
  }
  if (r.problems.length) {
    lines.push("", "Files we couldn't read:");
    for (const p of r.problems) lines.push(p.file ? `- \`${p.file}:${p.line}\` ${p.reason}` : `- ${p.reason}`);
  }
  return lines;
}

function testCoverage(graph) {
  const leaves = graph.nodes.filter((n) => n.type === "test");
  const lines = ["## Failing tests", ""];
  const failed = leaves.filter((n) => n.status === "failed");
  if (!failed.length) lines.push("None.");
  for (const n of failed) {
    const b = n.broken ?? {};
    const what = b.expect ?? (b.step ? `Step ${b.step}, ${n.steps[b.step - 1]?.text ?? "a step"}` : "The run");
    const shot = n.steps.map((x) => x.screenshot).filter(Boolean).at(-1);
    // The plain sentence a person reads, then the raw error for the agent
    const raw = b.raw && b.raw !== b.saw ? ` (raw: ${b.raw})` : "";
    const clip = n.clip?.video;
    lines.push(`- ${n.role} · \`${n.path}\` · ${n.kind ?? n.evidence?.[0]?.file ?? "test"} · ${n.fullTitle ?? n.label} — ${what}: ${b.saw ?? "did not hold"}${raw}${shot ? ` · ${shot}` : ""}${clip ? ` · ${clip}` : ""}`);
  }
  const passedOnRetry = leaves.filter((n) => n.flaky);
  if (passedOnRetry.length) lines.push("", "## Passed on retry", "", ...passedOnRetry.map((n) => `- ${n.role} · \`${n.path}\` · ${n.label} — failed once, then passed.`));
  lines.push("", "## Test coverage", "", "✓ passed · ✗ failed · ○ not run · — missing. Blank: not required and not written.", "");
  for (const role of graph.roles) {
    const pages = graph.nodes.filter((n) => n.type === "page" && n.role === role.name).sort((a, b) => a.path.localeCompare(b.path));
    if (!pages.length) continue;
    const own = leaves.filter((n) => n.role === role.name);
    const count = (st) => own.filter((n) => n.status === st).length;
    const required = pages.reduce((t, p) => t + (p.required?.length ?? 0), 0), waived = pages.reduce((t, p) => t + Object.keys(p.waived ?? {}).length, 0);
    lines.push(`### ${role.name}`, "", `**${role.name}:** ${required} required · ${count("passed")} passed · ${count("failed")} failed · ${count("not-run")} not run · ${count("missing")} missing · ${waived} waived`, "");
    const withCode = !!graph.repoTests?.placed;
    lines.push(`| Page | Type |${withCode ? " your code |" : ""} ${KINDS.join(" | ")} |`, `|${" --- |".repeat(KINDS.length + (withCode ? 3 : 2))}`);
    for (const p of pages) {
      const cells = KINDS.map((kind) => {
        const of = own.filter((n) => n.page === p.id && n.kind === kind);
        if (!of.length) return p.waived?.[kind] ? `waived: ${p.waived[kind]}` : "";
        const worst = RESULT_ORDER.find((st) => of.some((n) => n.status === st));
        return MARK[worst] + (of.length > 1 ? ` ×${of.length}` : "");
      });
      const mine = own.filter((n) => n.page === p.id && n.source === "repo");
      const worstMine = RESULT_ORDER.find((st) => mine.some((n) => n.status === st));
      const code = mine.length ? MARK[worstMine] + (mine.length > 1 ? ` ×${mine.length}` : "") : "";
      lines.push(`| ${[`\`${p.path}\``, p.pageType ?? "static", ...(withCode ? [code] : []), ...cells].join(" | ")} |`);
    }
    lines.push("");
  }
  lines.push(...behaviorCoverage(graph));
  const recordingErrors = leaves.filter((n) => n.clipError);
  if (recordingErrors.length) lines.push("## Recording errors", "", ...recordingErrors.map((n) => `- ${n.role} · \`${n.path}\` · ${n.label} — ${n.clipError}`), "");
  lines.push("## Not run", "");
  const reasons = new Map(), fixes = new Map();
  for (const n of leaves.filter((x) => x.status === "not-run")) { reasons.set(n.reason, [...(reasons.get(n.reason) ?? []), n.test]); if (NOT_RUN_FIX[n.notRun]) fixes.set(n.reason, NOT_RUN_FIX[n.notRun]); }
  if (!reasons.size) lines.push("None.");
  for (const [reason, ids] of [...reasons].sort((a, b) => b[1].length - a[1].length)) lines.push(`- ${reason} — ${ids.length}: ${ids.join(", ")}${fixes.has(reason) ? `. To run: ${fixes.get(reason)}` : ""}`);
  lines.push(...repoCoverage(graph));
  lines.push("", "## Test file problems", "");
  if (!graph.testProblems?.length) lines.push("None.");
  for (const p of graph.testProblems ?? []) lines.push(`- ${p}`);
  lines.push("");
  return lines;
}

const BEHAVIOR_TEXT = { failed: "failed", proven: "proven", untested: "untested" };
// Per journey, each page's behaviors: untested first, so the gaps lead
function behaviorCoverage(graph) {
  const all = graph.nodes.filter((n) => n.type === "behavior");
  if (!all.length) return [];
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const lines = ["## Behaviors", "", "What each page does, seen or not. Proven: a linked test passed and none failed. Untested: no linked test ran.", ""];
  for (const role of graph.roles) {
    const own = all.filter((n) => n.role === role.name);
    if (!own.length) continue;
    const count = (st) => own.filter((n) => n.status === st).length;
    lines.push(`### ${role.name}`, "", `**${role.name}:** ${own.length} behaviors · ${count("proven")} proven · ${count("failed")} failed · ${count("untested")} untested`, "");
    const pages = [...new Set(own.map((n) => n.page))].map((id) => byId.get(id)).sort((a, b) => a.path.localeCompare(b.path));
    for (const p of pages) {
      lines.push(`- \`${p.path}\``);
      const rank = (n) => ["untested", "failed", "proven"].indexOf(n.status);
      for (const b of own.filter((n) => n.page === p.id).sort((a, c) => rank(a) - rank(c))) {
        const linked = b.tests.map((id) => byId.get(id)).map((s) => `${s.test} (${s.status})`);
        lines.push(`  - ${BEHAVIOR_TEXT[b.status]} · ${b.title}${b.unseen ? " · out of sight" : ""} — when ${b.trigger[0].toLowerCase()}${b.trigger.slice(1)}${linked.length ? ` · ${linked.join(", ")}` : " · no test links it"}`);
      }
    }
    lines.push("");
  }
  return lines;
}
