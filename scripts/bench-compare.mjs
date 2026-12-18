#!/usr/bin/env node
// Times the visual history's before and after on a real app, step by step:
// the newest changes with a page, each opened as a person opens one
// (compare), cold and then again. Prints each comparison's time and where
// it went, from the work log the Dev panel shows.
//
//   node scripts/bench-compare.mjs --app <git repo of the app> [--n 5] [--out <folder>] [--backend <url>] [--json <file>] [--warm]
//
// --warm: copies of the app are started first, as a garden that takes no
// pictures starts them (warmUp), and that time is told apart
//
// The app's own repository gets worktrees while it runs: use a copy.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { options } from "./args.mjs";
import { buildChanges } from "../src/changes.mjs";
import { buildGraph } from "../src/graph.mjs";
import { scanRepository } from "../src/scan.mjs";
import { createVisualHistory } from "../src/visual-history.mjs";
import { createWorkLog } from "../src/work-log.mjs";

const { opt, flag } = options(process.argv.slice(2));
const app = resolve(opt("--app") ?? "");
const n = Number(opt("--n", "5"));
const out = resolve(opt("--out", join("out", "bench", "garden")));
const backend = opt("--backend");
const again = !flag("--once");
if (backend) Object.assign(process.env, { VITE_SUPABASE_URL: backend, VITE_SUPABASE_PUBLISHABLE_KEY: "lab-anon-key", VITE_SUPABASE_PROJECT_ID: "lab" });
if (!flag("--keep")) await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const t0 = performance.now(), secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
const scan = await scanRepository(app);
const graph = buildGraph({ repoName: basename(app), scan });
const pages = new Set(graph.nodes.filter((x) => x.type === "page" && x.role === "guest" && !/[:*[\]]/.test(x.path)).map((x) => x.path));
const { changes } = await buildChanges({ app, scan, dir: join(out, "changes") });
const picked = changes.filter((c) => c.recipe?.commit && Object.keys(c.byPage ?? {}).some((p) => pages.has(p))).slice(0, n);
console.log(`read in ${secs(performance.now() - t0)}: ${pages.size} visitor pages, ${changes.length} changes, ${picked.length} picked`);

const log = createWorkLog();
const visual = createVisualHistory({ repo: app, out, log, history: async () => ({ changes }), soFar: () => ({ changes, full: true }) });
const results = [];
if (flag("--warm")) {
  const began = performance.now();
  await visual.warmUp(changes.map((c) => c.id));
  console.log(`warmed up in ${secs(performance.now() - began)}`);
}
for (const round of again ? ["cold", "kept"] : ["cold"]) {
  for (const c of picked) {
    const path = Object.keys(c.byPage).find((p) => pages.has(p));
    const began = performance.now();
    const { status, body } = await visual.compare({ header: visual.token, search: new URLSearchParams({ id: c.id, path, role: "guest" }), graph });
    const ms = performance.now() - began;
    const said = ["before", "after"].map((side) => (body?.[side]?.html ? "ok" : body?.[side]?.reason ?? "none")).join(" / ");
    results.push({ round, id: c.id.slice(7, 15), path, ms: Math.round(ms), status, said, alike: body?.alike ?? null });
    console.log(`${round} ${c.id.slice(7, 15)} ${path}: ${secs(ms)} (${status}; ${said}${body?.alike ? `; ${body.alike}` : ""})`);
  }
}
await visual.close();

// Where the time went: each phase's total over every row, and the slowest rows
const view = log.view();
const totals = [...(view?.totals ?? [])].sort((a, b) => b.ms - a.ms);
console.log("\nwhere the time went (sum over rows, side by side counts twice):");
for (const t of totals.slice(0, 20)) console.log(`  ${t.name.padEnd(40)} ${secs(t.ms).padStart(8)}  ×${t.n}`);
const rows = [];
const walk = (list, depth = 0) => { for (const r of list ?? []) { rows.push({ depth, label: r.label, ms: r.end === null ? null : r.end - r.start, phases: (r.phases ?? []).map((p) => [p.name, p.end === null ? null : p.end - p.start]) }); walk(r.rows, depth + 1); } };
walk(view?.rows);
const json = opt("--json");
if (json) await writeFile(json, JSON.stringify({ app: basename(app), results, totals, rows }, null, 2));
