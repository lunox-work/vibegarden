#!/usr/bin/env node
// Is this code faster than that one? The before and after of the newest
// changes (bench-compare.mjs --ahead), timed with the old code and the new in
// turn on the same apps, several times each, and told as medians with their
// spread, whether both came to the same, and whether the difference is clear.
//
//   node scripts/bench-turns.mjs [--old origin/main] [--new <commit>] [--rounds 3] [--n 6] [--app <a copy of an app's repository>]… [--only visitor|member|app] [--by day] [--json <file>]
//
// --old, --new: a commit, or a checkout's folder. Without --new, the code here
// as it is now, uncommitted work included.
//
// It times a made-up app (bench-app.mjs) as Visitor and as Member, whose pages
// are behind a sign-in, then each --app as Visitor. The app's repository gets
// worktrees while it runs: use a copy.
//
// Every run starts from an empty folder. One of the old code goes first and
// isn't counted: it pays for what is kept outside that folder (the package
// managers' stores, what macOS checks once), and its result is the one the
// others are held against. Then old, new, new, old…, so a machine that slows
// down slows both. A run waits up to a minute for the machine to be quiet.
import { execFileSync, spawn } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { availableParallelism, loadavg, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const HERE = fileURLToPath(new URL("..", import.meta.url));
const QUIET_MS = 60_000;

const middle = (list) => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// Two lists of times. Clear only where no run of one is as fast as any run of
// the other: with three each, chance alone does that one time in ten. Fewer
// than three say nothing
export function verdict(was, now) {
  const [a, b] = [was, now].map((list) => list.filter((ms) => Number.isFinite(ms)));
  if (!a.length || !b.length) return null;
  const clear = a.length > 2 && b.length > 2 && (Math.max(...b) < Math.min(...a) || Math.min(...b) > Math.max(...a));
  return { was: middle(a), now: middle(b), change: middle(b) / middle(a) - 1, clear };
}
// The order of each round: old first, then new first, and so on
export const turns = (rounds) => Array.from({ length: rounds }, (_, i) => (i % 2 ? ["new", "old"] : ["old", "new"]));
// What a run came to: each change's states, in no order of time
export const cameTo = (run) => Object.fromEntries(run.results.filter((r) => r.round === "ahead").map((r) => [r.id, [r.outcome?.state ?? "unsettled", ...Object.entries(r.states).sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, state]) => `${path} ${state}`)].join(", ")]));
// The changes that came out otherwise than in another run, each with what it
// came to there and here
export function unlike(run, other) {
  const [now, was] = [cameTo(run), cameTo(other)];
  return [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((id) => now[id] !== was[id]).map((id) => `${id}: ${was[id] ?? "nothing"} → ${now[id] ?? "nothing"}`);
}
// The times told of a run: to the end, to the first change that shows
// something and to the second, then each phase summed over the pages
export function timesOf(run) {
  const total = run.results.find((r) => r.round === "ahead-total");
  return { "all of it": total?.ms, "first to show": total?.showing[0], "second to show": total?.showing[1], ...Object.fromEntries(run.totals.map((t) => [`· ${t.name}`, t.ms])) };
}

const secs = (ms) => (Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)} s` : "–");
const spread = (list) => { const l = list.filter(Number.isFinite); return l.length ? `${(Math.min(...l) / 1000).toFixed(1)}–${(Math.max(...l) / 1000).toFixed(1)}` : "–"; };
export function table(runs, { phases = 6 } = {}) {
  const all = { old: runs.filter((r) => r.which === "old").map((r) => timesOf(r.run)), new: runs.filter((r) => r.which === "new").map((r) => timesOf(r.run)) };
  const names = [...new Set([...all.old, ...all.new].flatMap(Object.keys))];
  const rows = names.map((name) => ({ name, was: all.old.map((t) => t[name]), now: all.new.map((t) => t[name]) })).map((r) => ({ ...r, found: verdict(r.was, r.now) })).filter((r) => r.found);
  const whole = rows.filter((r) => !r.name.startsWith("·"));
  const parts = rows.filter((r) => r.name.startsWith("·")).sort((a, b) => Math.max(b.found.was, b.found.now) - Math.max(a.found.was, a.found.now)).slice(0, phases);
  return ["| | old | new | change | |", "|---|---|---|---|---|", ...[...whole, ...parts].map(({ name, was, now, found }) =>
    `| ${name} | ${secs(found.was)} (${spread(was)}) | ${secs(found.now)} (${spread(now)}) | ${found.change > 0 ? "+" : ""}${Math.round(found.change * 100)}% | ${found.clear ? (found.change < 0 ? "faster" : "slower") : "not clear"} |`)].join("\n");
}

const there = (path) => access(path).then(() => true, () => false);
// A checkout of the code to time. A commit is written out into a folder of its
// own, with the packages here where its lockfile is the same
async function codeOf(what, into) {
  if (await stat(what).then((s) => s.isDirectory(), () => false)) return { dir: await realpath(what), name: basename(await realpath(what)) };
  const rev = execFileSync("git", ["-C", HERE, "rev-parse", "--short", `${what}^{commit}`], { encoding: "utf8" }).trim();
  await mkdir(into, { recursive: true });
  execFileSync("tar", ["-x", "-C", into], { input: execFileSync("git", ["-C", HERE, "archive", rev, "src", "package.json", "package-lock.json"], { maxBuffer: 1 << 30 }) });
  const [theirs, ours] = await Promise.all([into, HERE].map((dir) => readFile(join(dir, "package-lock.json"), "utf8")));
  if (theirs === ours && await there(join(HERE, "node_modules"))) await symlink(await realpath(join(HERE, "node_modules")), join(into, "node_modules"));
  else execFileSync("npm", ["ci", "--ignore-scripts", "--prefer-offline", "--no-audit", "--no-fund"], { cwd: into, stdio: "ignore" });
  return { dir: into, name: rev };
}

async function quiet() {
  const enough = availableParallelism() / 2;
  if (loadavg()[0] > enough) process.stderr.write(`  the load is ${loadavg()[0].toFixed(1)}: waiting up to a minute for ${enough} or less\n`);
  for (const until = Date.now() + QUIET_MS; loadavg()[0] > enough && Date.now() < until;) await delay(2000);
  return +loadavg()[0].toFixed(1);
}
async function once({ code, app, role, more, scratch }) {
  const load = await quiet(), out = join(scratch, "out"), json = join(scratch, "run.json");
  await rm(json, { force: true });
  const child = spawn(process.execPath, [join(HERE, "scripts/bench-compare.mjs"), "--src", code.dir, "--app", app, "--role", role, "--ahead", "--out", out, "--json", json, ...more], { stdio: ["ignore", "pipe", "pipe"] });
  let said = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (text) => { said = (said + text).slice(-4000); });
  const status = await new Promise((done) => child.once("exit", done));
  if (status !== 0) throw new Error(`A run of ${code.name} on ${basename(app)} ended with ${status}:\n${said}`);
  await rm(out, { recursive: true, force: true });
  return { load, run: JSON.parse(await readFile(json, "utf8")) };
}

async function main(argv) {
  const { options } = await import("./args.mjs"), { opt } = options(argv);
  const rounds = Number(opt("--rounds", "3")), only = opt("--only");
  const more = ["--n", opt("--n", "6"), ...(opt("--by") ? ["--by", opt("--by")] : [])];
  const given = argv.flatMap((arg, i) => (arg === "--app" ? [resolve(argv[i + 1])] : []));
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-bench-")));
  let api = null;
  try {
    const old = await codeOf(opt("--old", "origin/main"), join(scratch, "old"));
    const now = opt("--new") ? await codeOf(opt("--new"), join(scratch, "new")) : { dir: HERE, name: `${basename(HERE)}, as it is now` };
    const apps = [];
    if (only !== "app") {
      const [{ makeApp, packages }, { backend }] = await Promise.all([import("./bench-app.mjs"), import("../test/corpus/open.mjs")]);
      const modules = await packages();
      api = await backend();
      const app = await makeApp({ dir: join(scratch, "app"), modules, api: api.url });
      for (const [name, role] of [["visitor", "guest"], ["member", "member"]]) if (!only || only === name) apps.push({ name: `the made-up app, as ${name === "member" ? "Member" : "Visitor"}`, app, role });
    }
    if (!only || only === "app") for (const [i, app] of given.entries()) apps.push({ name: `app ${i + 1}, as Visitor`, app, role: "guest" });
    if (!apps.length) throw new Error("Nothing to time: --only app needs an --app.");
    console.log(`old: ${old.name}. new: ${now.name}. ${rounds} rounds, after one run that isn’t counted.`);
    const kept = [];
    for (const { name, app, role } of apps) {
      const time = (code) => once({ code, app, role, more, scratch });
      const first = await time(old), runs = [];
      if (!first.run.results.some((r) => r.round === "ahead")) throw new Error(`${name}: no change with a page to compare.`);
      for (const round of turns(rounds)) for (const which of round) {
        const ran = { which, ...await time(which === "old" ? old : now) };
        ran.unlike = unlike(ran.run, first.run);
        runs.push(ran);
        process.stderr.write(`  ${name}: ${which} ${secs(timesOf(ran.run)["all of it"])} at a load of ${ran.load}\n`);
      }
      const others = (which) => [...new Set(runs.filter((r) => r.which === which).flatMap((r) => r.unlike))];
      console.log(`\n**${name}** (load ${Math.min(...runs.map((r) => r.load))} to ${Math.max(...runs.map((r) => r.load))})\n\n${table(runs)}\n`);
      for (const [which, code] of [["old", "The old code, run again,"], ["new", "The new code"]]) {
        const changed = others(which);
        console.log(changed.length ? `${code} came to something else than the first run:\n${changed.map((line) => `  ${line}`).join("\n")}` : `${code} came to the same for every change.`);
      }
      kept.push({ name, first, runs });
    }
    if (opt("--json")) await writeFile(opt("--json"), JSON.stringify({ old: old.name, new: now.name, rounds, apps: kept }, null, 2));
  } finally {
    api?.close();
    await rm(scratch, { recursive: true, force: true });
  }
}
if (process.argv[1] && await realpath(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
