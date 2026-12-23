#!/usr/bin/env node
// Times the visual history's before and after on a real app, step by step:
// the newest changes with a page, each opened as a person opens one
// (compare), cold and then again. Prints each comparison's time and where
// it went, from the work log the Dev panel shows.
//
//   node scripts/bench-compare.mjs --app <git repo of the app> [--n 5] [--out <folder>] [--backend <url>] [--json <file>] [--warm] [--stable <file>] [--as-opened] [--read <ms>]
//
// --warm: copies of the app are started first, as a garden that takes no
// pictures starts them (warmUp), and that time is told apart
//
// --as-opened: as a garden that takes no pictures, which compares nothing
// beforehand. --read <ms>: a pause after each comparison, as a person reads
// it, in which a garden may get on with the next
//
// --stable <file>: an earlier run's --json. Each side's page, copied again
// here, must be the same as there: a shorter wait that makes a copy differ
// from run to run would show changes that aren't there
//
// --by day: the newest --n days, each as one change (first state to last)
//
// --before <date>: with --days, only days up to that date (2025-03-08)
// --days <k>: the commits of the newest k days with a Visitor page, with --n large
//
// --net tally|record|replay [--net-file <file>]: arm A (docs/runs/2026-12-21-recorded-network.md).
// tally counts every page's data requests and leaves them be; record opens each
// Visitor page of the app as it is now (its dev server on a port of its own),
// keeps what its data requests were answered with in the file, and ends; replay
// answers every version's data requests from that file and fails what it holds
// no answer for, then prints what was asked, matched and not
//
// --waits still=<ms>,idle=<ms>,bars=1: shorter waits before a copy, and a bar fixed along the top taken out of it; virtual=1: the page’s clock run ahead
//
// --stand-in <k> (with --by day, --ahead): a day with a page that showed an error or a blank is tried with up to k older ends
//
// --later (with --ahead): then compare the pages a change left to be opened
//
// --ahead: the newest --n changes with a page are compared beforehand, as a
// garden that takes pictures compares them (prefetch), from an empty folder.
// It prints when each change was settled and when each showed something, the
// dev-server starts, restarts and versions opened, and where the time went.
// --json keeps each change's states and a print of every side it kept, so
// --stable <earlier run> says where the states or the sides differ
//
// --role <name>: that user's journey (member), opened with a demo login as the
// garden opens it, instead of Visitor's. --src <checkout>: the code timed is
// that checkout's src/, and this script's own flags stay (bench-turns.mjs)
//
// The app's own repository gets worktrees while it runs: use a copy.
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { options } from "./args.mjs";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createTape } from "./net-tape.mjs";

const { opt, flag } = options(process.argv.slice(2));
const src = resolve(opt("--src", fileURLToPath(new URL("..", import.meta.url))));
const from = (file) => import(pathToFileURL(join(src, "src", file)));
const [{ buildChanges }, { launchBrowser }, { capture, net, versionAt, waits }, { dayEntries, dayOf }, { buildGraph }, { pagesOf }, { scanRepository }, { DEMO_WAYS, createVisualHistory }, { createWorkLog }, { wayNamed }] =
  await Promise.all(["changes", "browser", "change-capture", "change-days", "graph", "pages", "scan", "visual-history", "work-log", "change-demo"].map((name) => from(`${name}.mjs`)));
const app = resolve(opt("--app") ?? "");
// A demo login with sample rows in its lists first, as the garden tries it,
// where the code timed has them
const ways = () => ["samples", ...DEMO_WAYS].filter((name) => wayNamed(name));
const role = opt("--role", "guest"), whose = role === "guest" ? "visitor" : role;
const n = Number(opt("--n", "5"));
const out = resolve(opt("--out", join("out", "bench", "garden")));
const backend = opt("--backend");
const again = !flag("--once");
if (backend) Object.assign(process.env, { VITE_SUPABASE_URL: backend, VITE_SUPABASE_PUBLISHABLE_KEY: "lab-anon-key", VITE_SUPABASE_PROJECT_ID: "lab" });
if (!flag("--keep")) await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const t0 = performance.now(), secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
const scan = await scanRepository(app);
// Member joins a garden once a visitor is stopped at the sign-in: here, by being asked for
const graph = buildGraph({ repoName: basename(app), scan, configRoles: role === "guest" ? [] : [{ name: role }] });
const pages = new Set(pagesOf(graph, role).filter((x) => !/[:*[\]]/.test(x.path)).map((x) => x.path));
const { changes } = await buildChanges({ app, scan, dir: join(out, "changes") });
// --by day: each day's commits are one change (src/change-days.mjs)
const day = opt("--by") === "day";
// --days <k>: only the commits of the newest k days that have a Visitor page,
// whichever the grain, so a per-change and a per-day run cover the same code
const until = opt("--before") ?? "9999";
const hasPage = (c) => dayOf(c.at) <= until && c.recipe?.commit && Object.keys(c.byPage ?? {}).some((p) => pages.has(p));
const keptDays = opt("--days") ? new Set([...new Set(changes.filter(hasPage).map((c) => dayOf(c.at)))].slice(0, Number(opt("--days")))) : null;
const within = keptDays ? changes.filter((c) => c.kind === "commit" && keptDays.has(dayOf(c.at))) : changes;
const asked = day ? dayEntries(within) : within;
const picked = asked.filter((c) => c.recipe?.commit && Object.keys(c.byPage ?? {}).some((p) => pages.has(p))).slice(0, n);
console.log(`read in ${secs(performance.now() - t0)}: ${pages.size} ${whose} pages, ${changes.length} changes, ${picked.length} picked`);

// --waits still=150,idle=250,bars=1: shorter waits before a copy (src/change-capture.mjs waits)
for (const pair of (opt("--waits") ?? "").split(",").filter(Boolean)) { const [k, v] = pair.split("="); waits[k] = typeof waits[k] === "boolean" ? v === "1" : Number(v); }
const mode = opt("--net"), netFile = resolve(opt("--net-file", join("out", "bench", "net.json")));
if (mode === "record") {
  const tape = createTape("record", netFile), port = 5299, url = new URL(`http://127.0.0.1:${port}`);
  const server = spawn("node", [join(app, "node_modules", "vite", "bin", "vite.js"), "--port", String(port), "--strictPort", "--host", "127.0.0.1"], { cwd: app, stdio: "ignore" });
  for (let i = 0; i < 120; i++) { if (await fetch(url).then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 500)); }
  const browser = await launchBrowser({ installs: false });
  net.tape = tape;
  const wanted = [...pages].sort();
  for (const address of wanted) {
    const side = await capture(browser, versionAt(url, app), { address, at: "2026-12-01T12:00:00.000Z", role: "guest", journeys: ["guest"] });
    console.log(`recorded ${address}: ${side.reason ?? "ok"}${side.partial ? " (partial)" : ""}`);
  }
  await tape.save();
  console.log(JSON.stringify(tape.summary()));
  await browser.close(); server.kill();
  process.exit(0);
}
const tape = mode ? createTape(mode, netFile) : null;
if (tape) { if (mode === "replay") await tape.load(); net.tape = tape; }
const log = createWorkLog({ max: 5000 }); // every row kept: the first ones say what the first result waited for
// Versions opened: rows the visual history names "version <rev>"
let versions = 0;
const opened = [], began = Date.now();
const counted = (row) => (label, opts) => { if (/^version /.test(label)) { versions++; opened.push([label.slice(8), +((Date.now() - began) / 1000).toFixed(1)]); } const r = row(label, opts); return Object.create(r, { row: { value: counted(r.row) } }); };
const told = { ...log, row: counted(log.row) };
let push = () => {};
const visual = createVisualHistory({ repo: app, out, log: told, scan: () => scan, ways, history: async () => ({ changes: day ? asked : changes }), soFar: () => ({ changes: day ? asked : changes, full: true }), push: () => push() });
const results = [];
if (flag("--ahead")) {
  const SHOWS = ["ready", "rule", "new", "gone"], began = performance.now(), settledAt = new Map(), showedAt = new Map();
  push = () => {
    const now = visual.comparisons, at = performance.now() - began;
    // Left for its packages is not settled: the round with installs settles it
    for (const [id, { state }] of Object.entries(now.prefetch ?? {})) if (state !== "left" && !settledAt.has(id)) settledAt.set(id, at);
    for (const [id, journeys] of Object.entries(now.pages ?? {})) if (!showedAt.has(id) && Object.values(journeys).some((states) => Object.values(states).some((state) => SHOWS.includes(state)))) showedAt.set(id, at);
    for (const id of Object.keys(now.rules ?? {})) if (!showedAt.has(id)) showedAt.set(id, at);
  };
  await visual.prefetch({ graph, changes: picked, role, full: true });
  const total = performance.now() - began, now = visual.comparisons;
  console.log(`compared ahead in ${secs(total)}: ${settledAt.size} of ${picked.length} settled, ${showedAt.size} showing`);
  const showing = [...showedAt.values()].sort((a, b) => a - b);
  for (const k of [1, 5, 10]) if (showing[k - 1] !== undefined) console.log(`  ${String(k).padStart(2)} showing at ${secs(showing[k - 1])}`);
  // Each side as it was kept, opened from the store: no version is started
  for (const c of picked) {
    const states = now.pages?.[c.id]?.[role] ?? {}, sides = {};
    for (const [path, state] of Object.entries(states)) {
      if (!["ready", "same", "unsure", "rule", "new", "gone"].includes(state)) continue;
      const { body } = await visual.compare({ header: visual.token, search: new URLSearchParams({ id: c.id, path, role }), graph });
      sides[path] = ["before", "after"].map((side) => (body?.[side]?.html ? createHash("sha1").update(body[side].html).digest("hex").slice(0, 12) : null));
    }
    results.push({ round: "ahead", id: c.id.slice(7, 15), settled: settledAt.has(c.id) ? Math.round(settledAt.get(c.id)) : null, showed: showedAt.has(c.id) ? Math.round(showedAt.get(c.id)) : null,
      outcome: now.prefetch?.[c.id] ?? null, states, why: now.why?.[c.id]?.[role] ?? {}, whole: now.whole?.[c.id] ?? null, later: now.later?.[c.id]?.[role] ?? [], rules: (now.rules?.[c.id] ?? []).length, sides });
    console.log(`  ${c.id.slice(7, 15)} settled ${settledAt.has(c.id) ? secs(settledAt.get(c.id)) : "never"}: ${now.prefetch?.[c.id]?.state ?? "-"} ${JSON.stringify(states)}`);
  }
  // --stand-in <k>: a day whose version showed an error or a blank page is tried again
  // with an older end: the day's own earlier commits as its after, then the
  // commits before its before. Told: which stood in, and what came of it
  if (opt("--stand-in") && day) {
    const k = Number(opt("--stand-in")), bad = /error from the dev server|blank page/;
    for (const c of picked.filter((x) => Object.values(now.why?.[x.id]?.[role] ?? {}).some((w) => bad.test(w)))) {
      const members = c.members ?? [], tries = [];
      for (let j = 1; j <= Math.min(k, members.length - 1); j++) tries.push({ how: `after is ${j} commit${j > 1 ? "s" : ""} earlier in the day`, recipe: { commit: members[j].recipe.commit, ...(c.recipe.parent ? { parent: c.recipe.parent } : {}) }, spans: members.length - j });
      for (let j = 1; j <= k && c.recipe.parent; j++) {
        const parent = (await new Promise((done) => spawn("git", ["-C", app, "rev-parse", `${c.recipe.parent}~${j}`]).stdout.on("data", (d) => done(String(d).trim())).on("end", () => done(null))));
        if (parent) tries.push({ how: `before is ${j} commit${j > 1 ? "s" : ""} earlier than the day’s`, recipe: { commit: c.recipe.commit, parent }, spans: members.length + j });
      }
      let said = "no version of those stood in";
      for (const [i, t] of tries.entries()) {
        const entry = { ...c, id: `${c.id}~${i}`, recipe: t.recipe };
        asked.push(entry);
        await visual.prefetch({ graph, changes: [entry], role, full: true });
        const states = visual.comparisons.pages?.[entry.id]?.[role] ?? {}, why = visual.comparisons.why?.[entry.id]?.[role] ?? {};
        const shown = Object.values(states).filter((s) => ["ready", "same"].includes(s)).length, broken = Object.values(why).filter((w) => bad.test(w)).length;
        console.log(`  ${c.id} stand-in ${t.how}: ${shown} pages compared, ${broken} still broken`);
        if (shown && !broken) { said = `${t.how}; ${shown} pages compared; the comparison spans ${t.spans} of ${members.length} commits`; break; }
      }
      console.log(`  ${c.id}: ${said}`);
    }
  }
  // --later: the pages left to be opened (the rest of a change, past the first
  // that shows something) are compared as a person opening each would, and
  // what each came to is told, in the time it took
  if (flag("--later")) {
    const began = performance.now(), found = {};
    for (const c of picked) for (const path of now.later?.[c.id]?.[role] ?? []) {
      const at = performance.now();
      await visual.compare({ header: visual.token, search: new URLSearchParams({ id: c.id, path, role }), graph });
      found[`${c.id.slice(7, 15)} ${path}`] = [visual.comparisons.pages?.[c.id]?.[role]?.[path] ?? null, Math.round(performance.now() - at)];
    }
    console.log(`later pages compared in ${secs(performance.now() - began)}: ${JSON.stringify(found)}`);
    results.push({ round: "later", found });
  }
  results.push({ round: "ahead-total", ms: Math.round(total), showing: showing.map(Math.round) });
}
if (flag("--as-opened")) visual.onlyAsOpened?.();
const read = Number(opt("--read", "0"));
if (flag("--warm")) {
  const began = performance.now();
  await visual.warmUp(changes.map((c) => c.id));
  console.log(`warmed up in ${secs(performance.now() - began)}`);
}
for (const round of flag("--ahead") ? [] : again ? ["cold", "kept"] : ["cold"]) {
  for (const c of picked) {
    const path = Object.keys(c.byPage).find((p) => pages.has(p));
    const began = performance.now();
    const { status, body } = await visual.compare({ header: visual.token, search: new URLSearchParams({ id: c.id, path, role }), graph });
    const ms = performance.now() - began;
    const said = ["before", "after"].map((side) => (body?.[side]?.html ? "ok" : body?.[side]?.reason ?? "none")).join(" / ");
    const hash = Object.fromEntries(["before", "after"].map((side) => [side, body?.[side]?.html ? createHash("sha1").update(body[side].html).digest("hex").slice(0, 12) : null]));
    results.push({ round, id: c.id.slice(7, 15), path, ms: Math.round(ms), status, said, alike: body?.alike ?? null, hash });
    console.log(`${round} ${c.id.slice(7, 15)} ${path}: ${secs(ms)} (${status}; ${said}${body?.alike ? `; ${body.alike}` : ""})`);
    if (read) await new Promise((done) => setTimeout(done, read));
  }
}
await visual.close();
if (tape) { console.log(`\nnet ${mode}: ${JSON.stringify(tape.summary())}`); results.push({ round: "net", ...tape.summary() }); }

// Where the time went: each phase's total over every row, and the slowest rows
const view = log.view();
const totals = [...(view?.totals ?? [])].sort((a, b) => b.ms - a.ms);
console.log("\nwhere the time went (sum over rows, side by side counts twice):");
for (const t of totals.slice(0, 20)) console.log(`  ${t.name.padEnd(40)} ${secs(t.ms).padStart(8)}  ×${t.n}`);
const rows = [];
const walk = (list, depth = 0) => { for (const r of list ?? []) { rows.push({ depth, label: r.label, at: r.start, ms: r.end === null ? null : r.end - r.start, phases: (r.phases ?? []).map((p) => [p.name, p.end === null ? null : p.end - p.start]) }); walk(r.rows, depth + 1); } };
walk(view?.rows);
const phase = (name) => totals.find((t) => t.name === name);
console.log(`\nversions opened ${versions}; dev servers started ${phase("starting its dev server")?.n ?? 0}, started again ${phase("starting its dev server again")?.n ?? 0}, switched ${phase("switching its files")?.n ?? 0}`);
// The same copies as an earlier run's
const earlier = opt("--stable");
if (earlier && flag("--ahead")) {
  const then = new Map(JSON.parse(await readFile(earlier, "utf8")).results.filter((r) => r.round === "ahead").map((r) => [r.id, r]));
  let same = 0, both = 0, states = 0;
  for (const r of results.filter((r) => r.round === "ahead")) {
    const was = then.get(r.id);
    if (!was) continue;
    // In any order: what a page or a change came to, not when
    const sorted = (value) => JSON.stringify(Array.isArray(value) ? [...value].sort() : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1))) : value);
    for (const key of ["outcome", "states", "why", "whole", "later", "rules"]) if (sorted(was[key]) !== sorted(r[key])) { states++; console.log(`  ${r.id} ${key}: ${JSON.stringify(was[key])} → ${JSON.stringify(r[key])}`); }
    for (const [path, pair] of Object.entries(r.sides)) for (const [i, print] of pair.entries()) {
      const before = was.sides?.[path]?.[i];
      if (!before || !print) continue;
      both++;
      if (before === print) same++; else console.log(`  differs from the earlier run: ${r.id} ${path} ${i ? "after" : "before"}`);
    }
  }
  console.log(`\nstable: ${states} states differ; ${same} of ${both} sides copied the same as the earlier run`);
} else if (earlier) {
  const then = new Map(JSON.parse(await readFile(earlier, "utf8")).results.filter((r) => r.round === "cold").map((r) => [r.id, r.hash]));
  let same = 0, both = 0;
  for (const r of results.filter((r) => r.round === "cold")) {
    for (const side of ["before", "after"]) {
      const a = then.get(r.id)?.[side], b = r.hash?.[side];
      if (!a || !b) continue;
      both++;
      if (a === b) same++;
      else console.log(`  differs from the earlier run: ${r.id} ${side}`);
    }
  }
  console.log(`\nstable: ${same} of ${both} sides copied the same as the earlier run`);
}
const cold = results.filter((r) => r.round === "cold").map((r) => r.ms).sort((a, b) => a - b);
if (cold.length) console.log(`cold: median ${secs(cold[cold.length >> 1])}, total ${secs(cold.reduce((a, b) => a + b, 0))}`);
const json = opt("--json");
if (json) await writeFile(json, JSON.stringify({ app: basename(app), versions, opened, results, totals, rows }, null, 2));
