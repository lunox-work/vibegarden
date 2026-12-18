// npm run corpus -- <verb>: Vibegarden's sign-in parts alone, on many
// open-source apps, recording for each signed-in user which way got in, or
// why none did. For working on Vibegarden: outside npm test and the package.
//
//   read [id…]                       tier 0 on every app in the list, or those named
//   open [id…] [--jobs 2] [--all]    tier 1 (the filter of tier 0 first; --all skips it)
//        [--lean]                    each app's packages deleted once its row is kept
//        [--no-init]                 the garden beside the app, not inside its dev
//                                    server (by default vibegarden init runs in the clone)
//   signin [id…]                     tier 2, on apps whose sign-in has a stand-in
//   report [run] [--against <run>]   the report of a run (the newest by default)
//   find <library>                   candidates to add, never added by itself
//
// The list is at $VIBEGARDEN_CORPUS, else ~/.vibegarden-corpus/repos.json
// (test/corpus/repos.example.json shows its shape). Clones, packages and
// runs are in out/corpus (VIBEGARDEN_CORPUS_OUT moves it).
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, "C. A corpus"
import { execFileSync } from "node:child_process";
import { appendFile, mkdir, mkdtemp, readFile, readdir, rm, statfs, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createSigninLog, followSaved } from "../src/signin-report.mjs";
import { options } from "./args.mjs";
import { MADE_UP_SUPABASE, SUPABASE_HOST, sharedBrowser, viewFor } from "../test/corpus/browser.mjs";
import { runControls } from "../test/corpus/controls.mjs";
import { cloneApp, corepackEnv, installApp, managerCommand, namedManager, relaxEngine, tidyClone, tsxLoader } from "../test/corpus/fetch.mjs";
import { initClone, insideEnv, tryInside } from "../test/corpus/inside.mjs";
import { listPath, pick, readList } from "../test/corpus/list.mjs";
import { devServer, runsTs, tryApp } from "../test/corpus/open.mjs";
import { heldBy } from "../test/corpus/controls.mjs";
import { readApp } from "../test/corpus/read.mjs";
import { appOutcome, readGarden, readSigninLog, runFailures } from "../test/corpus/record.mjs";
import { compare, reportText, summarise } from "../test/corpus/report.mjs";
import { signinApp, standInFor } from "../test/corpus/signin.mjs";

const HERE = fileURLToPath(new URL("..", import.meta.url));
const ROOT = resolve(process.env.VIBEGARDEN_CORPUS_OUT ?? join(HERE, "out", "corpus"));
const argv = process.argv.slice(2), verb = argv.shift();
const { opt, flag } = options(argv);
const ids = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && /^--(?:jobs|against|deadline)$/.test(argv[i - 1])));
const say = (text) => console.log(text);
const vibegarden = (() => { try { return execFileSync("git", ["rev-parse", "HEAD"], { cwd: HERE, encoding: "utf8" }).trim(); } catch { return null; } })();
const stamp = () => new Date().toISOString().replace(/\.\d+Z$/, "").replaceAll(":", "-");

// Apps two at a time (or --jobs), each a promise that never rejects
async function pool(items, jobs, work) {
  const out = [], queue = items.map((item, i) => [item, i]);
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, async () => { for (let next; (next = queue.shift());) out[next[1]] = await work(next[0]); }));
  return out;
}

async function newRun() {
  const dir = join(ROOT, "runs", stamp());
  await mkdir(dir, { recursive: true });
  return dir;
}
async function keep(run, record) {
  await writeFile(join(run, `${record.id}.json`), `${JSON.stringify(record, null, 2)}\n`);
  await appendFile(join(run, "results.jsonl"), `${JSON.stringify(record)}\n`);
}
const MIN_FREE = 5 * 2 ** 30;
const freeBytes = async () => { try { const s = await statfs(ROOT); return s.bavail * s.bsize; } catch { return null; } };
// Every node_modules in a clone, for --lean
async function dropPackages(id) {
  const dirs = (() => { try { return execFileSync("find", [join(ROOT, "apps", id), "-name", "node_modules", "-type", "d", "-prune"], { encoding: "utf8" }).split("\n").filter(Boolean); } catch { return []; } })();
  for (const d of dirs) await rm(d, { recursive: true, force: true }).catch(() => {});
}
const base = (entry, tier) => ({ id: entry.id, pin: entry.pin, vibegarden, tier });

// Tier 0: the clone, read. { record, dir, read }
async function readOne(entry) {
  const t = Date.now();
  let dir;
  try { dir = await cloneApp(entry, ROOT); } catch (error) { return { record: { ...base(entry, 0), ms: Date.now() - t, outcome: "didn't clone", why: error.message.replace(/^didn't clone: /, "") } }; }
  const cloned = Date.now() - t;
  try {
    const read = await readApp(dir, entry);
    return { dir, read, record: { ...base(entry, 0), ms: read.ms, cloneMs: cloned, app: read.app, cell: read.cell, read: read.read, pass: read.pass, why: read.why, outcome: read.pass ? "read" : "nothing behind a check" } };
  } catch (error) {
    return { dir, record: { ...base(entry, 0), ms: Date.now() - t, outcome: "didn't start", why: `couldn't be read: ${error.message.split("\n")[0]}` } };
  }
}

// Tier 1 (and the start of tier 2): the app's own dev server on made-up
// settings, its garden, its controls. more(ctx): tier 2's tries, given the
// garden while it is open
// init: vibegarden init in the clone first, and the garden inside its dev
// server where init could put it there (tier 1 alone)
async function openOne(entry, options) {
  const { all = false, tier = 1 } = options;
  const first = await readOne(entry);
  if (!first.read || (!first.read.pass && !all)) return first.record;
  const t = Date.now(), { record: read } = first, dir = first.dir, appDir = entry.app ? join(dir, entry.app) : dir;
  const record = { ...base(entry, tier), ms: 0, app: read.app, cell: read.cell, read: read.read };
  // No install on a nearly full disk: an install that runs out of room
  // breaks this machine's other work, not only the corpus
  const free = await freeBytes();
  if (free !== null && free < MIN_FREE) return { ...record, ms: Date.now() - t, outcome: appOutcome({ stopped: "didn't install" }), why: `not installed: ${(free / 2 ** 30).toFixed(1)} GB free, under ${MIN_FREE / 2 ** 30}` };
  say(`${entry.id}: installing`);
  const relaxed = await relaxEngine(dir);
  try { return await installAndOpen(entry, { first, t, record, dir, appDir, relaxed }, options); } finally { await relaxed.undo(); await tidyClone(dir); }
}
async function installAndOpen(entry, { first, t, record, dir, appDir, relaxed }, { browser, deadlineMs, tier = 1, signin = null, init = false }) {
  const { record: read } = first;
  const installed = await installApp(dir, entry.app ?? null, ROOT, { log: say });
  const passed = [...(installed.passed ?? []), ...relaxed.passed];
  record.install = { ms: installed.ms, manager: installed.manager, ...(installed.version ? { version: installed.version } : {}), ...(passed.length ? { passed } : {}), cached: !!installed.cached };
  if (!installed.ok) return { ...record, ms: Date.now() - t, outcome: appOutcome({ stopped: "didn't install" }), why: installed.why };
  // How its dev script is run: by the manager it names, through corepack,
  // and with tsx where it runs a .ts file with plain node
  const pkg = JSON.parse(await readFile(join(appDir, "package.json"), "utf8").catch(() => "{}"));
  const named = namedManager(dir, entry.app ?? null), tsx = runsTs(pkg) ? await tsxLoader(ROOT, { log: say }) : null;
  // pnpm's engine check off for its dev script too (the environment
  // reaches an .npmrc's; the workspace's own is relaxEngine's)
  const how = { manager: managerCommand(installed.manager, named), tsx, env: { ...corepackEnv(join(ROOT, "cache")), ...(installed.manager === "pnpm" ? { npm_config_engine_strict: "false" } : {}) } };
  if (tsx) record.start = { tsx: true };
  const prepared = init && tier === 1 ? await initClone(dir, appDir) : null;
  if (prepared) record.init = { changed: prepared.changed, ms: prepared.ms, ...(prepared.said ? { said: prepared.said } : {}) };
  if (prepared?.changed.length) {
    const view = viewFor(browser);
    try {
      say(`${entry.id}: vibegarden init changed ${prepared.changed.length} files; starting its dev server`);
      const got = await tryInside({
        deadlineMs,
        serve: devServer({ dir: appDir, workspace: dir, scan: first.read.scan, ...how, env: { ...how.env, ...insideEnv() } }),
        // The visitor's own browser for the controls: the corpus's, fenced
        visitorState: async (url, pages) => {
          const context = await (await view.launch()).newContext();
          try {
            const page = await context.newPage();
            for (const path of [...pages.slice(0, 12), ...(pages.length ? [] : ["/"])]) await page.goto(new URL(path, url).href, { waitUntil: "load", timeout: 20000 }).then(() => page.waitForTimeout(500)).catch(() => {});
            return await heldBy(context, url);
          } finally { await context.close().catch(() => {}); }
        },
      });
      Object.assign(record, got, { start: { ...record.start, ...got.start } });
    } catch (error) {
      const why = String(error.message ?? error).split("\n")[0];
      return { ...record, ms: Date.now() - t, outcome: "didn't start", why: why.replace(/^didn't start: /, "") };
    } finally {
      await view.close();
      await prepared.undo();
    }
    record.ms = Date.now() - t;
    record.outcome = appOutcome({ late: record.late, visitor: record.visitor, users: record.users });
    record.failures = runFailures(record);
    return record;
  }
  await prepared?.undo();
  const stand = signin ? await standInFor(entry, first.read) : null;
  // A single-page app is given a Supabase address on supabase.co, which its
  // page's own rules let it reach and the fence answers here; an app whose
  // server asks too is given the local one, which its server reaches
  let backendUrl = null;
  const inBrowser = read.cell.row === "vite";
  const view = viewFor(browser, { standIn: (u) => (SUPABASE_HOST.test(u.hostname) ? stand?.url ?? backendUrl : null) });
  const log = createSigninLog({ max: 500 });
  let late = false, served = null;
  try {
    say(`${entry.id}: starting its dev server`);
    const got = await tryApp({ name: entry.id }, {
      root: dir, sessions: null, keepLate: true, copies: true, deadlineMs,
      serve: async (ctx) => { backendUrl = ctx.api.url; served = await devServer({ dir: appDir, workspace: dir, scan: first.read.scan, answers: inBrowser ? MADE_UP_SUPABASE : stand?.url ?? null, ...how })(ctx); return served; },
      gardenOptions: { app: entry.app ?? null, launch: view.launch, pictureLimit: 12 },
      onGarden: (garden) => { const follow = followSaved(log); garden.subscribe((s) => follow(s.graph, garden.pictures ?? new Map())); },
      inspect: async ({ garden, out, api, url, late: wasLate }) => {
        late = wasLate;
        say(`${entry.id}: controls`);
        const pages = [...(garden.pictures ?? new Map()).values()].filter((p) => p.role === "guest" && p.status === "captured").map((p) => new URL(p.url ?? p.path, url).pathname);
        const controls = await runControls({ garden, repo: dir, url, log, browser: await view.launch(), pages }).catch((error) => ({ emptyState: `error: ${error.message.split("\n")[0]}`, visitorState: null }));
        const tier2 = signin ? await signin({ garden, out, url, dir, appDir, entry, stand, view, log, read: first.read }).catch((error) => ({ tries: [{ try: "all", ok: false, why: error.message.split("\n")[0] }], garden: null })) : null;
        const last = tier2?.garden ?? garden, tries = tier2?.tries ?? null;
        const state = readGarden(last, { log: log.view(), file: await readSigninLog(out), plan: await last.standIn?.().catch(() => null) });
        await tier2?.garden?.close();
        // What the person's own context sent (the harness signing in) is
        // theirs, not the garden's
        const heard = [...api.heard, ...(stand?.heard ?? []).filter((h) => !h.person).map((h) => ({ method: h.method, url: h.path, demo: false, signin: /^\/auth\/v1\/(?:token|logout|signup)$/.test(h.path) }))];
        const sent = { writes: heard.filter((h) => !["GET", "HEAD", "OPTIONS"].includes(h.method) && !h.signin && !/^\/rest\/v1\/rpc\//.test(h.url)).length, demoToken: heard.filter((h) => h.demo).length, elsewhere: [...view.elsewhere].sort() };
        // The garden's own words about what it tried and what stopped it
        const notes = (last.log ?? []).filter((l) => l.level !== "info" || /demo login|copy|stand-in|sign-in/i.test(l.text)).slice(-12).map((l) => `${l.level}: ${l.text}`.slice(0, 300));
        return { ...state, controls, sent, tries, notes, stopped: served?.stopped?.() ?? null };
      },
    });
    Object.assign(record, got.more);
    record.start = { ...record.start, ms: served?.ms ?? null, warmMs: served?.warm?.ms ?? null, warmed: served?.warm?.pages ?? null };
  } catch (error) {
    const why = String(error.message ?? error).split("\n")[0];
    return { ...record, ms: Date.now() - t, outcome: /^didn't start/.test(why) ? "didn't start" : "didn't start", why: why.replace(/^didn't start: /, "") };
  } finally {
    await view.close();
    stand?.close();
  }
  record.ms = Date.now() - t;
  record.late = late;
  record.outcome = appOutcome({ late, visitor: record.visitor, users: record.users });
  // Its server stopped by itself with nobody in: it didn't start, said why
  if (record.stopped && !["in", "demo", "some"].includes(record.outcome)) Object.assign(record, { outcome: "didn't start", why: `it stopped: ${record.stopped}` });
  record.failures = runFailures(record);
  if (record.tries?.some((x) => x.ok === false)) record.failures.push(...record.tries.filter((x) => x.ok === false).map((x) => `try ${x.try}: ${x.why}`));
  return record;
}

async function runTier(tier) {
  const list = await readList();
  const apps = pick(list, ids, tier);
  if (!apps.length) { say(`No app in ${listPath()} is marked for tier ${tier}.`); return 0; }
  const run = await newRun();
  say(`Tier ${tier} on ${apps.length} app${apps.length === 1 ? "" : "s"}: ${run}`);
  let failed = 0;
  if (tier === 0) {
    await pool(apps, Number(opt("--jobs", "4")), async (entry) => {
      const { record } = await readOne(entry);
      await keep(run, record);
      say(`${record.id}: ${record.outcome}${record.why ? ` (${record.why})` : ""}, ${record.read ? `${record.read.pages} pages, ${record.read.behindACheck} behind a check, ${record.cell.row} × ${record.cell.library}` : ""} ${record.ms} ms`);
    });
  } else {
    const sessions = await mkdtemp(join(tmpdir(), "vibegarden-corpus-sessions-"));
    process.env.VIBEGARDEN_SESSIONS = sessions;
    const browser = sharedBrowser();
    try {
      await pool(apps, Number(opt("--jobs", "2")), async (entry) => {
        const record = await openOne(entry, { browser, deadlineMs: Number(opt("--deadline", tier === 2 ? "300" : "180")) * 1000, all: flag("--all") || ids.length > 0, tier, signin: tier === 2 ? signinApp : null, init: !flag("--no-init") });
        await keep(run, record);
        if (flag("--lean")) await dropPackages(entry.id);
        if (record.failures?.length) failed++;
        say(`${record.id}: ${record.outcome}${record.why ? ` (${record.why})` : ""}${record.users ? `; ${record.users.map((u) => `${u.who} ${u.outcome}${u.way ? ` by ${u.way}` : ""} ${u.opened}/${u.of}`).join(", ")}` : ""}${record.controls ? `; controls ${record.controls.emptyState}/${record.controls.visitorState}` : ""}${record.failures?.length ? `; FAILED: ${record.failures.join("; ")}` : ""} (${Math.round(record.ms / 1000)} s)`);
      });
    } finally {
      await browser.close();
      await rm(sessions, { recursive: true, force: true }).catch(() => {});
    }
  }
  await writeReport(run);
  return failed;
}

async function runsDir() { return (await readdir(join(ROOT, "runs")).catch(() => [])).sort(); }
async function results(run) {
  const text = await readFile(join(run, "results.jsonl"), "utf8").catch(() => null);
  if (text === null) throw new Error(`No results in ${run}`);
  return text.split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
const runPath = async (name) => (name ? (name.includes("/") ? resolve(name) : join(ROOT, "runs", name)) : join(ROOT, "runs", (await runsDir()).at(-1) ?? "none"));
async function writeReport(run, against = null) {
  const now = await results(run), before = against ? await results(against) : null;
  const text = reportText(summarise(now), { run: run.split("/").at(-1), against: against?.split("/").at(-1), diff: before ? compare(now, before) : null });
  await writeFile(join(run, "report.md"), text);
  say(`\n${text}`);
}

// Candidates for the list: repositories whose package.json names the library
const PACKAGES = { supabase: "@supabase/supabase-js", firebase: "firebase", clerk: "@clerk/nextjs", authjs: "next-auth", "better-auth": "better-auth", lucia: "lucia", "iron-session": "iron-session" };
const PERMISSIVE = /^(?:MIT|Apache-2\.0|BSD-[23]-Clause|ISC|0BSD|Unlicense)$/;
async function find(library) {
  if (!library) throw new Error("Which library? npm run corpus -- find supabase");
  const name = PACKAGES[library] ?? library;
  const gh = (...args) => { try { return execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { return null; } };
  const found = JSON.parse(gh("search", "code", `"${name}"`, "--filename", "package.json", "--limit", "40", "--json", "repository,path") ?? "[]");
  const seen = new Set();
  for (const hit of found) {
    const repo = hit.repository.nameWithOwner;
    if (seen.has(repo)) continue;
    seen.add(repo);
    const info = JSON.parse(gh("api", `repos/${repo}`, "--jq", "{license: .license.spdx_id, pushed: .pushed_at, archived: .archived, size: .size, fork: .fork, branch: .default_branch}") ?? "null");
    if (!info || info.archived || info.fork || !PERMISSIVE.test(info.license ?? "") || info.pushed < new Date(Date.now() - 365 * 864e5).toISOString()) continue;
    const pin = (gh("api", `repos/${repo}/commits/${info.branch}`, "--jq", ".sha") ?? "").trim();
    const app = hit.path.replace(/\/?package\.json$/, "");
    say(JSON.stringify({ id: "a??", repo: `https://github.com/${repo}.git`, pin, ...(app ? { app } : {}), license: info.license, tiers: [0] }));
  }
  say("\nNothing was added: pick and pin by hand into the list.");
}

const USAGE = "npm run corpus -- read|open|signin [id…] | report [run] [--against <run>] | find <library>";
try {
  if (verb === "read") process.exitCode = await runTier(0) ? 1 : 0;
  else if (verb === "open") process.exitCode = await runTier(1) ? 1 : 0;
  else if (verb === "signin") process.exitCode = await runTier(2) ? 1 : 0;
  else if (verb === "report") await writeReport(await runPath(ids[0]), opt("--against") ? await runPath(opt("--against")) : null);
  else if (verb === "find") await find(ids[0]);
  else { say(USAGE); process.exitCode = verb ? 1 : 0; }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
