// The five apps' run (test/apps) as one Markdown report: a table of every
// app and journey, then each app's rules and the pages that ended pending,
// fallen to the ground or growing as a sapling, with why. CI appends it to the job's
// summary; locally it prints.
//
//   node scripts/apps-report.mjs [folder]     (out/apps by default)
//
// A developer's words: this is the CI report, not the viewer.
// Spec: docs/specs/2026-12-13-apps-ci-design.md
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const folder = resolve(process.argv[2] ?? process.env.VIBEGARDEN_APPS_OUT ?? fileURLToPath(new URL("../out/apps", import.meta.url)));
// The apps in the order the suite runs them
const ORDER = ["brochure", "starter", "spa", "next-saas", "monorepo"];

const reports = [];
for (const name of await readdir(folder).catch(() => [])) {
  const report = await readFile(join(folder, name, "report.json"), "utf8").then(JSON.parse, () => null);
  if (report) reports.push(report);
}
reports.sort((a, b) => (ORDER.indexOf(a.name) + 1 || 99) - (ORDER.indexOf(b.name) + 1 || 99) || a.name.localeCompare(b.name));

const code = (s) => `\`${s}\``;
const list = (paths) => (paths.length ? paths.map(code).join(", ") : "–");
const lines = ["## Vibegarden on five apps", ""];
if (!reports.length) {
  lines.push(`No reports in ${folder}: the run didn't start.`);
} else {
  const passed = reports.filter((r) => r.rules.every((x) => x.ok)).length;
  const absent = ORDER.filter((name) => !reports.some((r) => r.name === name));
  lines.push(`${passed} of ${reports.length} apps pass every rule.${absent.length ? ` No report for ${absent.join(", ")}: not run, or the run stopped before it.` : ""}`, "");
  lines.push("| App | Journey | Opened | Pending | Fallen | Saplings | As expected |", "|---|---|---:|---:|---:|---:|:---:|");
  for (const r of reports) {
    const journeys = Object.values(r.journeys);
    if (!journeys.length) lines.push(`| **${r.title}** | – | | | | | ✗ |`);
    journeys.forEach((j, i) => lines.push(`| ${i ? "" : `**${r.title}**`} | ${j.label} | ${j.opened.length} | ${j.pending.length} | ${Object.keys(j.fallen).length} | ${j.sapling.length} | ${j.as === "expected" ? "✓" : "✗"} |`));
  }
  for (const r of reports) {
    lines.push("", `### ${r.title}`, "", `${r.stack}. ${r.pages} pages, garden ${r.host === "vite" ? "inside the Vite dev server" : "through the proxy"}, ${r.seconds} s.`, "");
    for (const rule of r.rules) lines.push(`- ${rule.ok ? "✓" : "✗"} ${rule.name}${rule.detail && !rule.ok ? `: ${rule.detail}` : ""}`);
    for (const j of Object.values(r.journeys)) {
      lines.push("", `**${j.label}**`, "");
      lines.push(`- Opened: ${list(j.opened)}`);
      lines.push(`- Pending: ${j.pendingWhy.length ? j.pendingWhy.map((p) => `${code(p.path)} (${p.why})`).join(", ") : "–"}`);
      lines.push(`- Fallen: ${j.fallenWhy.length ? j.fallenWhy.map((p) => `${code(p.path)} (${p.why === "under" ? "under a fallen page" : `${p.why}${p.reason ? `: ${p.reason}` : ""}`})`).join(", ") : "–"}`);
      lines.push(`- Saplings: ${list(j.sapling)}`);
      if (j.differences.length) lines.push(`- **Not as expected:** ${j.differences.join("; ")}`);
    }
  }
}
process.stdout.write(`${lines.join("\n")}\n`);
