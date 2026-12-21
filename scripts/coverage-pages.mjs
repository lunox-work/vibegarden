#!/usr/bin/env node
// Bench arm B (docs/runs/2026-12-21-faster-ideas.md): which of the app's own
// modules ran on each Visitor page today, from Chromium's JS coverage, set
// beside the pages the scan names for each change (whatChanged) and the pages
// that came out different in a bench run.
//
//   node scripts/coverage-pages.mjs --app <copy of an app> --out <file>          # opens each page at the app as it is
//   node scripts/coverage-pages.mjs --app <copy> --read <file> --window <bench --json files, comma-separated> [--by day]
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { options } from "./args.mjs";
import { launchBrowser } from "../src/browser.mjs";
import { buildChanges } from "../src/changes.mjs";
import { dayEntries, dayOf } from "../src/change-days.mjs";
import { buildGraph } from "../src/graph.mjs";
import { pagesOf } from "../src/pages.mjs";
import { scanRepository } from "../src/scan.mjs";

const { opt, flag } = options(process.argv.slice(2));
const app = resolve(opt("--app", ""));
const scan = await scanRepository(app);
const graph = buildGraph({ repoName: basename(app), scan });
const pages = [...new Set(pagesOf(graph, "guest").filter((x) => !/[:*[\]]/.test(x.path)).map((x) => x.path))].sort();

if (opt("--out")) {
  const port = 5298, url = `http://127.0.0.1:${port}`;
  const server = spawn("node", [join(app, "node_modules", "vite", "bin", "vite.js"), "--port", String(port), "--strictPort", "--host", "127.0.0.1"], { cwd: app, stdio: "ignore" });
  for (let i = 0; i < 120; i++) { if (await fetch(url).then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 500)); }
  const browser = await launchBrowser({ installs: false }), ran = {};
  for (const path of pages) {
    const context = await browser.newContext(), page = await context.newPage();
    await page.coverage.startJSCoverage({ resetOnNavigation: false, reportAnonymousScripts: false });
    await page.goto(url + path, { waitUntil: "load", timeout: 15000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 500));
    const entries = await page.coverage.stopJSCoverage();
    // A module of the app ran: its top level did, so some range of it counted
    ran[path] = [...new Set(entries.filter((e) => e.url.startsWith(`${url}/src/`) && e.functions.some((f) => f.ranges.some((r) => r.count > 0))).map((e) => new URL(e.url).pathname.slice(1)))].sort();
    await context.close();
  }
  await browser.close(); server.kill();
  await writeFile(resolve(opt("--out")), JSON.stringify(ran));
  console.log(`${pages.length} pages; modules that ran on a page: ${Object.values(ran).map((l) => l.length).join(" ")}`);
  process.exit(0);
}

const ran = JSON.parse(await readFile(resolve(opt("--read")), "utf8"));
const { changes } = await buildChanges({ app, scan, dir: join("out", "bench", "coverage-changes") });
const entries = flag("--by") || opt("--by") === "day" ? dayEntries(changes) : changes;
const byId = new Map(entries.map((e) => [e.id, e]));
// the bench's states for each change in the window
const states = new Map();
for (const file of (opt("--window") ?? "").split(",").filter(Boolean)) for (const r of JSON.parse(await readFile(resolve(file), "utf8")).results.filter((x) => x.round === "ahead")) states.set(r.id, r.states);
const SHOWS = new Set(["ready", "rule", "new", "gone"]);
const filesOf = (e) => (e.files ?? []).map((f) => f.path);
let scanPages = 0, coverPages = 0, missed = 0, extra = 0, naming = [], shared = 0;
const rows = [];
for (const [id, was] of states) {
  const e = [...byId.values()].find((x) => x.id.slice(7, 15) === id || x.id.endsWith(id));
  if (!e) continue;
  const files = new Set(filesOf(e));
  const byCode = pages.filter((p) => (ran[p] ?? []).some((m) => files.has(m)));
  const byScan = Object.keys(e.byPage ?? {}).filter((p) => pages.includes(p));
  const showed = Object.entries(was).filter(([, s]) => SHOWS.has(s)).map(([p]) => p);
  const skipped = showed.filter((p) => !byCode.includes(p));
  scanPages += byScan.length; coverPages += byCode.length; missed += skipped.length; extra += byCode.filter((p) => !byScan.includes(p)).length;
  naming.push(byCode.length);
  rows.push({ id, files: files.size, byScan: byScan.length, byCode: byCode.length, showed, skipped });
}
for (const r of rows) console.log(`${r.id}: ${r.files} files; scan names ${r.byScan} pages, coverage ${r.byCode}; different ${JSON.stringify(r.showed)}${r.skipped.length ? `; coverage would skip ${JSON.stringify(r.skipped)}` : ""}`);
console.log(`\nchanges ${rows.length}; pages named by the scan ${scanPages}, by coverage ${coverPages}, coverage only ${extra}; pages that showed a difference coverage would skip: ${missed}; most pages one change names: ${Math.max(0, ...naming)}`);
const count = {};
for (const p of pages) for (const m of ran[p] ?? []) count[m] = (count[m] ?? 0) + 1;
console.log(`modules that ran on every page: ${Object.values(count).filter((n) => n === pages.length).length}; on at least half: ${Object.values(count).filter((n) => n >= pages.length / 2).length}`);
