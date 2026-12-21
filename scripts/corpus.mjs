// npm run corpus -- <verb>: Vibegarden's sign-in parts alone, on many
// open-source apps, recording for each signed-in user which way got in, or
// why none did. For working on Vibegarden: outside npm test and the package.
//
//   read [id…]                       tier 0 on every app in the list, or those named
//   open [id…] [--jobs 2] [--all]    tier 1 (the filter of tier 0 first; --all skips it)
//        [--lean]                    each app's packages deleted once its row is kept
//        [--no-init]                 the garden beside the app, not inside its dev
//                                    server (by default vibegarden init runs in the clone)
//        [--cell next:authjs]        only the apps of these cells (stack:library, a
//                                    comma between several)
//        [--reason ran-out]          only the apps whose last record has this reason
//   signin [id…]                     tier 2, on apps whose sign-in has a stand-in
//                                    (Supabase, Firebase's emulator, Auth.js and
//                                    Better Auth on a local database, a mailbox
//                                    for links); takes --cell and --reason too
//        [--recording]               in place of its six tries, whether the signed-in page
//                                    opens from a recording of its own responses, with
//                                    no live backend (test/corpus/recording.mjs)
//        [--hold 3h]                 in place of its six tries, one sign-in held
//                                    that long (test/corpus/hold.mjs): tokens that
//                                    run out every few minutes, the person's page
//                                    open and closed, the garden started again,
//                                    a sign-out and in; "users stayed in N of M"
//   report [run] [--against <run>]   the report of a run (the newest by default),
//        [--check] [--accept]        beside the score (test/corpus/score.json):
//                                    --check fails a run that falls short of it,
//                                    --accept keeps this run's numbers as the score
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
import { cloneApp, corepackEnv, installApp, managerCommand, namedManager, prismaGenerate, relaxEngine, tidyClone, tsxLoader } from "../test/corpus/fetch.mjs";
import { databaseFor, withoutDatabase } from "../test/corpus/database.mjs";
import { initClone, insideEnv, tryInside } from "../test/corpus/inside.mjs";
import { listPath, pick, readList } from "../test/corpus/list.mjs";
import { devServer, runsTs, tryApp } from "../test/corpus/open.mjs";
import { heldBy } from "../test/corpus/controls.mjs";
import { readApp } from "../test/corpus/read.mjs";
import { appOutcome, readGarden, readSigninLog, runFailures, STOPPED_REASON } from "../test/corpus/record.mjs";
import { compare, reasonOf, reportText, summarise } from "../test/corpus/report.mjs";
import { cellArg, checkScore, readScore, writeScore } from "../test/corpus/score.mjs";
import { signinApp, standInFor } from "../test/corpus/signin.mjs";
import { holdApp, parseDuration } from "../test/corpus/hold.mjs";
import { recordingApp } from "../test/corpus/recording.mjs";

const HERE = fileURLToPath(new URL("..", import.meta.url));
const ROOT = resolve(process.env.VIBEGARDEN_CORPUS_OUT ?? join(HERE, "out", "corpus"));
const argv = process.argv.slice(2), verb = argv.shift();
const { opt, flag } = options(argv);
const ids = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && /^--(?:jobs|against|deadline|cell|reason|hold)$/.test(argv[i - 1])));
// --hold 3h: tier 2's long hold, for that long
const holdMs = opt("--hold") ? parseDuration(opt("--hold")) : null;
if (opt("--hold") && !holdMs) throw new Error(`--hold takes a duration, as 3h, 10m or 1h30m, not ${opt("--hold")}`);
// --cell next:authjs,vite:supabase and --reason ran-out: a run of some apps alone
const cells = opt("--cell") ? opt("--cell").split(",").map((c) => { const cell = cellArg(c.trim()); if (!cell) throw new Error(`--cell takes stack:library, as next:authjs, not ${c}`); return cell; }) : null;
const reasonWanted = opt("--reason");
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
  record.reason ??= STOPPED_REASON[record.outcome] ?? null;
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
  // Not one of the cells asked for: not run, and nothing kept
  if (cells && !cells.includes(`${first.record.cell?.row ?? "other"} × ${first.record.cell?.library ?? "other"}`)) return null;
  if (!first.read || (!first.read.pass && !all)) return first.record;
  const t = Date.now(), { record: read } = first, dir = first.dir, appDir = entry.app ? join(dir, entry.app) : dir;
  const record = { ...base(entry, tier), ms: 0, app: read.app, cell: read.cell, read: read.read };
  // No install on a nearly full disk: an install that runs out of room
  // breaks this machine's other work, not only the corpus
  const free = await freeBytes();
  if (free !== null && free < MIN_FREE) return { ...record, ms: Date.now() - t, outcome: appOutcome({ stopped: "didn't install" }), why: `not installed: ${(free / 2 ** 30).toFixed(1)} GB free, under ${MIN_FREE / 2 ** 30}` };
  say(`${entry.id}: installing`);
  const relaxed = await relaxEngine(dir), held = { close: async () => {} };
  try { return await installAndOpen(entry, { first, t, record, dir, appDir, relaxed, held }, options); } finally { await held.close(); await relaxed.undo(); await tidyClone(dir); }
}
async function installAndOpen(entry, { first, t, record, dir, appDir, relaxed, held }, { browser, deadlineMs, tier = 1, signin = null, init = false }) {
  const { record: read } = first;
  const installed = await installApp(dir, entry.app ?? null, ROOT, { log: say });
  const passed = [...(installed.passed ?? []), ...relaxed.passed];
  record.install = { ms: installed.ms, manager: installed.manager, ...(installed.version ? { version: installed.version } : {}), ...(passed.length ? { passed } : {}), cached: !!installed.cached };
  if (installed.native) record.install.native = installed.native;
  if (!installed.ok) return { ...record, ms: Date.now() - t, outcome: appOutcome({ stopped: "didn't install" }), why: installed.why };
  // Prisma's client, which the install's scripts would have made
  const prisma = await prismaGenerate(dir, { log: say, home: join(ROOT, "cache", "prisma-home") });
  if (prisma) record.install.prisma = prisma;
  // How its dev script is run: by the manager it names, through corepack,
  // and with tsx where it runs a .ts file with plain node
  const pkg = JSON.parse(await readFile(join(appDir, "package.json"), "utf8").catch(() => "{}"));
  const named = namedManager(dir, entry.app ?? null), tsx = runsTs(pkg) ? await tsxLoader(ROOT, { log: say }) : null;
  // pnpm's engine check off for its dev script too (the environment
  // reaches an .npmrc's; the workspace's own is relaxEngine's)
  const how = { manager: managerCommand(installed.manager, named), tsx, env: { ...corepackEnv(join(ROOT, "cache")), ...(installed.manager === "pnpm" ? { npm_config_engine_strict: "false" } : {}) } };
  if (tsx) record.start = { tsx: true };
  // A dev script that starts its own database: the copy's kind in its
  // place, and the rest of the script (database.mjs)
  const own = withoutDatabase(pkg);
  if (own) {
    const home = await mkdtemp(join(tmpdir(), "vibegarden-corpus-db-"));
    const made = await databaseFor({ dir: appDir, scan: first.read.scan, home });
    held.close = async () => { await made.close?.(); await rm(home, { recursive: true, force: true }).catch(() => {}); };
    how.script = own.script;
    Object.assign(how.env, made.env ?? {});
    record.start = { ...record.start, database: { dropped: own.dropped, script: own.script, said: made.said } };
    say(`${entry.id}: its dev script starts a database (${own.dropped.join(", ")}): ${made.env ? "one of the copy's kind in its place" : made.said}`);
  }
  // Next's own folder from an earlier run, which git leaves: its compiler's
  // cache names the files where that run found them (another checkout's
  // out/corpus), and fails on them here
  await rm(join(appDir, ".next"), { recursive: true, force: true }).catch(() => {});
  const prepared = init && tier === 1 ? await initClone(dir, appDir) : null;
  if (prepared) record.init = { changed: prepared.changed, ms: prepared.ms, ...(prepared.said ? { said: prepared.said, reason: "no-init" } : {}) };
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
      const why = String(error.message ?? error).split("\n")[0].replace(/^didn't start: /, "");
      // The app started, the garden inside it didn't answer: the garden
      // beside it, as with --no-init, on the clone put back as it was
      if (!error.noGarden) return { ...record, ms: Date.now() - t, outcome: "didn't start", why };
      record.init.fallback = { why: why.slice(0, 300) };
      say(`${entry.id}: the garden inside didn't answer; the garden beside it instead`);
    } finally {
      await view.close();
      await prepared.undo();
    }
    if (!record.init.fallback) {
      record.ms = Date.now() - t;
      record.outcome = appOutcome({ late: record.late, visitor: record.visitor, users: record.users });
      record.failures = runFailures(record);
      return record;
    }
  }
  await prepared?.undo();
  // Tier 2's stand-in for the app's sign-in service (test/corpus/signin.mjs):
  // what the corpus's browser answers for it, and the settings it gives the
  // app's dev server (an emulator's address, a database, the mailbox)
  const stand = signin ? await standInFor(entry, first.read, { appDir, root: ROOT, database: !!record.start?.database, log: (text) => say(`${entry.id}: ${text}`) }) : null;
  if (stand?.said) say(`${entry.id}: ${stand.said}`);
  if (stand?.unavailable) say(`${entry.id}: no stand-in: ${stand.unavailable}`);
  if (stand) record.standIn = { kind: stand.kind, kinds: stand.kinds, ...(stand.said ? { said: stand.said } : {}), ...(stand.unavailable ? { unavailable: stand.unavailable } : {}) };
  // A single-page app is given a Supabase address on supabase.co, which its
  // page's own rules let it reach and the fence answers here; an app whose
  // server asks too is given the local one, which its server reaches
  let backendUrl = null;
  const inBrowser = read.cell.row === "vite";
  const view = viewFor(browser, { standIn: (u) => stand?.route(u) ?? (SUPABASE_HOST.test(u.hostname) ? backendUrl : null) });
  if (stand?.env) Object.assign(how.env, stand.env);
  const log = createSigninLog({ max: 500 });
  let late = false, served = null;
  try {
    say(`${entry.id}: starting its dev server`);
    const got = await tryApp({ name: entry.id }, {
      root: dir, sessions: null, keepLate: true, copies: true, deadlineMs,
      serve: async (ctx) => { backendUrl = ctx.api.url; served = await devServer({ dir: appDir, workspace: dir, scan: first.read.scan, answers: inBrowser ? MADE_UP_SUPABASE : stand?.answers ?? null, ...how })(ctx); return served; },
      gardenOptions: { app: entry.app ?? null, launch: view.launch, pictureLimit: 12 },
      onGarden: (garden) => { const follow = followSaved(log); garden.subscribe((s) => follow(s.graph, garden.pictures ?? new Map())); },
      inspect: async ({ garden, out, api, url, late: wasLate }) => {
        late = wasLate;
        say(`${entry.id}: controls`);
        const pages = [...(garden.pictures ?? new Map()).values()].filter((p) => p.role === "guest" && p.status === "captured").map((p) => (p.url ? new URL(p.url, url).href : p.path));
        const controls = await runControls({ garden, repo: dir, url, log, browser: await view.launch(), pages }).catch((error) => ({ emptyState: `error: ${error.message.split("\n")[0]}`, visitorState: null }));
        const snapshot = async (g) => readGarden(g, { log: log.view(), file: await readSigninLog(out), plan: await g.standIn?.().catch(() => null) });
        const tier2 = signin ? await signin({ garden, out, url, dir, appDir, entry, stand, view, log, read: first.read, snapshot }).catch((error) => ({ tries: [{ try: "all", ok: false, why: error.message.split("\n")[0], reason: "other" }], garden: null })) : null;
        const last = tier2?.garden ?? garden, tries = tier2?.tries ?? null;
        // Tier 2's users as they were once a saved sign-in got in, before
        // the tries that end it
        const state = tier2?.state ?? await snapshot(last);
        await tier2?.garden?.close();
        // What the person's own context sent (the harness signing in) is
        // theirs, not the garden's
        // (the stand-in says which of what it heard is a sign-in, and which a write)
        const heard = [...api.heard, ...(stand?.heard ?? []).filter((h) => !h.person).map((h) => ({ method: h.method, url: h.path, from: h.from, demo: false, signin: stand.isSignin(h), write: stand.isWrite(h) }))];
        // Each write by method and path alone, never a body or a query, and
        // whether a browser or the app's server sent it
        const written = heard.filter((h) => h.write ?? (!["GET", "HEAD", "OPTIONS"].includes(h.method) && !h.signin && !/^\/rest\/v1\/rpc\//.test(h.url))).map((h) => ({ method: h.method, path: String(h.url).split(/[?#]/)[0], from: h.from ?? null }));
        const sent = { writes: written.length, written: written.slice(0, 20), demoToken: heard.filter((h) => h.demo).length, elsewhere: [...view.elsewhere].sort() };
        // The garden's own words about what it tried and what stopped it
        const notes = (last.log ?? []).filter((l) => l.level !== "info" || /demo login|copy|stand-in|sign-in/i.test(l.text)).slice(-12).map((l) => `${l.level}: ${l.text}`.slice(0, 300));
        return { ...state, controls, sent, tries, ...(tier2?.hold ? { hold: tier2.hold } : {}), ...(tier2?.recording ? { recording: tier2.recording } : {}), notes, stopped: served?.stopped?.() ?? null };
      },
    });
    Object.assign(record, got.more);
    record.start = { ...record.start, ms: served?.ms ?? null, warmMs: served?.warm?.ms ?? null, warmed: served?.warm?.pages ?? null };
  } catch (error) {
    const why = String(error.message ?? error).split("\n")[0];
    return { ...record, ms: Date.now() - t, outcome: /^didn't start/.test(why) ? "didn't start" : "didn't start", why: why.replace(/^didn't start: /, "") };
  } finally {
    await view.close();
    await stand?.close();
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
  let apps = pick(list, ids, tier);
  // Those whose last record says this reason, for an app or a user or a try
  if (reasonWanted) {
    const last = await lastRecords();
    apps = apps.filter((a) => last.has(a.id) && reasonsIn(last.get(a.id)).has(reasonWanted));
  }
  if (!apps.length) { say(reasonWanted ? `No app's last record has the reason ${reasonWanted}.` : `No app in ${listPath()} is marked for tier ${tier}.`); return 0; }
  const run = await newRun();
  if (cells || reasonWanted || ids.length) await writeFile(join(run, "asked.json"), `${JSON.stringify({ cells, reason: reasonWanted, ids }, null, 2)}\n`);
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
        const record = await openOne(entry, { browser, deadlineMs: Number(opt("--deadline", tier === 2 ? "300" : "180")) * 1000, all: flag("--all") || ids.length > 0 || !!cells || !!reasonWanted, tier, signin: tier === 2 ? (holdMs ? (args) => holdApp({ ...args, holdMs, say: (text) => say(`${entry.id}: ${text}`) }) : flag("--recording") ? recordingApp : signinApp) : null, init: !flag("--no-init") });
        if (!record) return;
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

// Each app's newest record, from every run kept
async function lastRecords() {
  const last = new Map();
  for (const name of await runsDir()) for (const r of await results(join(ROOT, "runs", name)).catch(() => [])) last.set(r.id, r);
  return last;
}
// Every reason a record carries
function reasonsIn(record) {
  const all = new Set([record.reason, record.init?.reason].filter(Boolean));
  for (const u of record.users ?? []) { all.add(reasonOf(u).reason); for (const t of u.tried ?? []) if (t.reason) all.add(t.reason); }
  for (const t of record.tries ?? []) if (t.reason) all.add(t.reason);
  return all;
}

async function runsDir() { return (await readdir(join(ROOT, "runs")).catch(() => [])).sort(); }
async function results(run) {
  const text = await readFile(join(run, "results.jsonl"), "utf8").catch(() => null);
  if (text === null) throw new Error(`No results in ${run}`);
  return text.split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
const runPath = async (name) => (name ? (name.includes("/") ? resolve(name) : join(ROOT, "runs", name)) : join(ROOT, "runs", (await runsDir()).at(-1) ?? "none"));
// The report, beside the score. check: whether the run holds it, false
// when it doesn't. accept: the run's numbers become the score
async function writeReport(run, against = null, { check = false, accept = false } = {}) {
  const now = await results(run), before = against ? await results(against) : null, summary = summarise(now);
  const asked = JSON.parse(await readFile(join(run, "asked.json"), "utf8").catch(() => "null"));
  const score = await readScore(), wrong = check ? checkScore(summary, score, { only: asked ? [...new Set(now.map((r) => `${r.cell?.row ?? "other"} × ${r.cell?.library ?? "other"}`))] : null }) : null;
  const text = reportText(summary, { run: run.split("/").at(-1), against: against?.split("/").at(-1), diff: before ? compare(now, before) : null, score, check: wrong });
  await writeFile(join(run, "report.md"), text);
  say(`\n${text}`);
  if (accept) {
    if (asked) throw new Error("Not accepted: this run was asked for some apps alone. Accept a run of the whole list.");
    await writeScore(summary);
    say("The score is this run's now (test/corpus/score.json). Say why it changed in the commit.");
  }
  return !wrong?.length;
}

// Candidates for the list: repositories whose package.json names the library
const PACKAGES = { supabase: "@supabase/supabase-js", firebase: "firebase", clerk: "@clerk/nextjs", authjs: "next-auth", "better-auth": "better-auth", lucia: "lucia", "iron-session": "iron-session" };
const PERMISSIVE = /^(?:MIT|Apache-2\.0|BSD-[23]-Clause|ISC|0BSD|Unlicense)$/;
async function find(library) {
  if (!library) throw new Error("Which library? npm run corpus -- find supabase");
  const name = PACKAGES[library] ?? library;
  const gh = (...args) => { try { return execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { return null; } };
  const found = JSON.parse(gh("search", "code", `"${name}"`, "--filename", "package.json", "--limit", "100", "--json", "repository,path") ?? "[]");
  const seen = new Set();
  // A package.json itself: code search also matches package.json.bak and
  // template files
  for (const hit of found.filter((h) => /(?:^|\/)package\.json$/.test(h.path))) {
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

const USAGE = "npm run corpus -- read|open|signin [id…] [--cell stack:library] [--reason <reason>] [--hold 3h] | report [run] [--against <run>] [--check] [--accept] | find <library>";
try {
  if (verb === "read") process.exitCode = await runTier(0) ? 1 : 0;
  else if (verb === "open") process.exitCode = await runTier(1) ? 1 : 0;
  else if (verb === "signin") process.exitCode = await runTier(2) ? 1 : 0;
  else if (verb === "report") process.exitCode = await writeReport(await runPath(ids[0]), opt("--against") ? await runPath(opt("--against")) : null, { check: flag("--check"), accept: flag("--accept") }) ? 0 : 1;
  else if (verb === "find") await find(ids[0]);
  else { say(USAGE); process.exitCode = verb ? 1 : 0; }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
