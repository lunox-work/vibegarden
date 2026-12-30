// npm run fresh: a newcomer's first run, timed. Sets Vibegarden up in a fresh
// copy of the lab's app exactly as npm run try does (init, then the app's own
// dev server), clicks nothing, and reads the garden's event stream until the
// five changes it shows are ready or the time runs out. Then prints when each thing
// happened, counted from the app's dev server starting.
//
//   npm run fresh                     this checkout, packed as try packs it
//   npm run fresh -- --published      what is on npm now
//   npm run fresh -- --limit 600      give up after so many seconds (900)
//   npm run fresh -- --between        then have one change between two of the
//                                     five built, as a person would, and time it
//   npm run fresh -- --warm           then start the dev server again on what
//                                     the run kept, and time that too
//
// Everything it read is kept in out/fresh/<time>/: the stream (events.jsonl),
// the dev server's output with VIBEGARDEN_DEBUG=1 (dev.log), try's own output,
// the sign-in log and report.json. The copy and its output folder are removed
// at the end, as after a try.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir, loadavg } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { options } from "./args.mjs";
import { STOPS } from "../src/change-stops.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const { flag, opt } = options(argv);
if (flag("--help") || flag("-h")) {
  console.log("Usage: npm run fresh [-- --published] [-- --limit <seconds>] [-- --between] [-- --warm]");
  process.exit(0);
}
const LIMIT = Number(opt("--limit", 900)) * 1000;
const SHOWS = ["ready", "rule", "new", "gone"];
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const dir = join(root, "out", "fresh", stamp);
mkdirSync(dir, { recursive: true });
const load = () => loadavg().map((n) => n.toFixed(1)).join(" ");

// ---- the try, kept running
const tryArgs = [join(root, "scripts", "try.mjs"), "--keep", "--dev-log", join(dir, "dev.log"), ...(flag("--published") ? ["--published"] : [])];
const loadAtStart = load();
console.log(`Load average at the start: ${loadAtStart}. Everything goes to ${dir}`);
const child = spawn(process.execPath, tryArgs, { cwd: root, env: { ...process.env, VIBEGARDEN_DEBUG: "1" }, stdio: ["ignore", "pipe", "pipe"] });
// The try's copy of the app is named for its process, and so is the folder its garden writes to
const output = join(homedir(), ".vibegarden", `lovable-try-${child.pid}`);
let said = "";
const lines = [];
const onLine = (fn) => lines.push(fn);
for (const stream of [child.stdout, child.stderr]) stream.on("data", (b) => {
  const text = b.toString();
  appendFileSync(join(dir, "try.log"), text);
  said += text;
  for (const fn of lines) fn(said);
});
let stopping = false;
const stop = (code) => {
  if (stopping) return;
  stopping = true;
  try { child.kill("SIGTERM"); } catch {}
  // try stops the app and removes the copy and its output, gigabytes of
  // packages among them: waited for, so nothing is left when this returns
  setTimeout(() => process.exit(code), 120_000).unref();
  child.once("exit", () => process.exit(code));
};
process.on("SIGINT", () => stop(130));
child.on("exit", (code) => { if (!stopping) { console.error(`npm run try stopped (${code}) before the run was over. Its output: ${join(dir, "try.log")}`); process.exit(1); } });
const waitFor = (re) => new Promise((done) => { const fn = (text) => { const m = re.exec(text); if (m) done(m); }; onLine(fn); fn(said); });

// The garden starts with the app's dev server, when a person would run npm run dev
await waitFor(/Starting the app's own dev server/);
const devStarted = Date.now();
const app = (await waitFor(/the app answers at (http:\/\/[\d.:]+)/))[1];
console.log(`The app answers at ${app}.`);

// ---- reading the stream
const events = join(dir, "events.jsonl");
function record(label, until) {
  const controller = new AbortController();
  const done = (async () => {
    while (!controller.signal.aborted) {
      try {
        const res = await fetch(`${app}/vibegarden/events`, { signal: controller.signal });
        const reader = res.body.getReader(), dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf("\n\n")) >= 0) {
            const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
            const data = chunk.split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6)).join("\n");
            if (!data) continue;
            let msg; try { msg = JSON.parse(data); } catch { continue; }
            if (msg.beat) continue;
            const at = Date.now();
            appendFileSync(events, `${JSON.stringify({ pass: label, at, msg })}\n`);
            if (until(msg)) controller.abort();
          }
        }
      } catch {}
      if (!controller.signal.aborted) await new Promise((r) => setTimeout(r, 500));
    }
  })();
  return { done, stop: () => controller.abort() };
}

// What a pass came to, from its messages: seconds from start
function summary(pass, start) {
  const s = (at) => +((at - start) / 1000).toFixed(1);
  const msgs = readFileSync(events, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.pass === pass);
  const out = { milestones: {}, users: {}, changes: {} };
  const first = (k, at, v) => { if (!(k in out.milestones)) out.milestones[k] = v === undefined ? s(at) : { s: s(at), ...v }; };
  const showing = new Map(), ready = new Map(), answered = new Map(), stops = new Map();
  let last = null;
  for (const { at, msg } of msgs) {
    if (msg.graph) {
      const g = msg.graph;
      first("tree drawn", Math.min(at, Date.parse(g.generatedAt) || at), { pages: g.nodes.length });
      for (const r of g.roles ?? []) {
        const u = (out.users[r.user] ??= { kind: r.kind });
        const f = r.filling ?? {};
        if (["done", "needs-signin", "stopped"].includes(f.state) && u.pictures?.state !== f.state) u.pictures = { state: f.state, done: f.done, of: f.of, s: s(at) };
        if (r.signin && r.signin !== "none" && !u.signedIn) u.signedIn = { way: r.signin, s: s(at) };
        if (r.demo?.state && !["trying", "opening"].includes(r.demo.state) && !u.demo) u.demo = { state: r.demo.state, why: r.demo.why ?? null, s: s(at) };
        u.status = r.status; u.reason = r.reason ?? null;
      }
    }
    // The latest change is the last of the five in number, 1, and is first ready
    for (const [i, stop] of (msg.changes?.stops ?? []).entries()) if (stop.state === "ready" && !stops.has(i + 1)) stops.set(i + 1, { s: s(at), ...(stop.why ? { why: stop.why } : {}) });
    const c = msg.comparisons;
    if (c) {
      last = c;
      for (const [id, byRole] of Object.entries(c.pages ?? {})) {
        const states = Object.values(byRole).flatMap((p) => Object.values(p));
        if (!answered.has(id)) answered.set(id, s(at));
        if ((states.some((x) => SHOWS.includes(x)) || c.rules?.[id]?.length) && !showing.has(id)) showing.set(id, s(at));
        if (states.includes("ready") && !ready.has(id)) ready.set(id, s(at));
      }
    }
  }
  const sorted = (m) => [...m.values()].sort((a, b) => a - b);
  const shows = sorted(showing), readies = sorted(ready);
  out.milestones["first change listed"] = shows[0] ?? null;
  out.milestones["first before and after"] = readies[0] ?? null;
  // Visitor's pictures all in, and every journey's
  const pictured = Object.values(out.users).filter((u) => u.kind !== "context" && u.pictures?.state === "done").map((u) => u.pictures.s);
  out.milestones["first journey pictured"] = pictured.length ? Math.min(...pictured) : null;
  for (let n = 1; n <= STOPS; n++) out.milestones[`change ${n} ready`] = stops.get(n) ?? null;
  const states = {};
  for (const byRole of Object.values(last?.pages ?? {})) for (const p of Object.values(byRole)) for (const x of Object.values(p)) states[x] = (states[x] ?? 0) + 1;
  out.changes = { answered: answered.size, showing: shows.length, withBeforeAndAfter: readies.length, pages: states, going: last?.going ?? null, late: last?.late ?? null };
  out.lastMessage = msgs.length ? s(msgs.at(-1).at) : null;
  return out;
}

// The package sets installed for old versions: when each began and was whole
function installs(start) {
  const folder = join(output, "packages");
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((n) => !n.startsWith(".") && !n.endsWith(".lock")).map((name) => {
    const at = statSync(join(folder, name)), mark = join(folder, name, ".vibegarden-packages.json");
    // The mark's birth: the garden touches it while the set is in use
    const whole = existsSync(mark) ? statSync(mark).birthtimeMs : null;
    return { began: +((at.birthtimeMs - start) / 1000).toFixed(1), whole: whole && +((whole - start) / 1000).toFixed(1), took: whole && +((whole - at.birthtimeMs) / 1000).toFixed(1) };
  }).sort((a, b) => a.began - b.began);
}

// Over once every change shown is ready, the whole history read
const allReady = () => (msg) => !!msg.changes?.stops?.length && !msg.changes.reading && msg.changes.stops.every((stop) => stop.state === "ready");
// start: a function, since the garden's output folder may not be made yet
// when its stream is first read
async function pass(label, start) {
  const rec = record(label, allReady());
  const timer = setTimeout(rec.stop, LIMIT);
  await rec.done;
  clearTimeout(timer);
  return summary(label, start());
}
function show(label, result, start) {
  console.log(`\n== ${label}`);
  for (const [k, v] of Object.entries(result.milestones)) console.log(`${k.padEnd(26)} ${v === null ? "not reached" : typeof v === "object" ? `${v.s} s (${Object.entries(v).filter(([x]) => x !== "s").map(([x, y]) => `${x} ${y}`).join(", ")})` : `${v} s`}`);
  for (const [user, u] of Object.entries(result.users)) console.log(`${user}: pictures ${u.pictures ? `${u.pictures.state} ${u.pictures.done}/${u.pictures.of} at ${u.pictures.s} s` : "not done"}; ${u.signedIn ? `signed in (${u.signedIn.way}) at ${u.signedIn.s} s` : "not signed in"}${u.demo ? `; demo login ${u.demo.state}${u.demo.why ? ` (${u.demo.why})` : ""} at ${u.demo.s} s` : ""}`);
  console.log(`changes: ${result.changes.answered} answered, ${result.changes.showing} showing something, ${result.changes.withBeforeAndAfter} with a before and after; pages ${JSON.stringify(result.changes.pages)}`);
  const sets = installs(start).filter((x) => x.began >= -1);
  if (sets.length) console.log(`package sets: ${sets.length}, each took ${sets.map((x) => x.took ?? "unfinished").join(", ")} s`);
  return { ...result, installs: sets };
}

const report = { stamp, loadAtStart, app, version: (/vibegarden (\S+) there only|Trying vibegarden (\S+)/.exec(said) ?? []).slice(1).find(Boolean) ?? null };
const cold = await pass("cold", () => devStarted);
report.cold = show("A newcomer's first run", cold, devStarted);
report.loadAfterCold = load();

// One change between two of the five, asked for from the garden's page as its
// list does: until it is ready, with what each of its pages came to
if (flag("--between")) {
  const url = `${app}/vibegarden/changes`, live = JSON.parse(/const LIVE = (.*);\nconst TRAFFIC = /.exec(await (await fetch(`${app}/vibegarden/`)).text())[1]);
  const { gaps = [] } = await (await fetch(url)).json(), gap = gaps.toSorted((a, b) => b.n - a.n)[0];
  if (!gap) console.log(cold.milestones[`change ${STOPS} ready`] ? "\nNo change stands between two of the five." : "\nNone between was asked for: the five weren't all ready in time (--limit).");
  else {
    const { list } = await (await fetch(`${url}?${new URLSearchParams({ older: gap.older, newer: gap.newer })}`)).json(), { id } = list[Math.floor(list.length / 2)], start = Date.now();
    const res = await fetch(`${url}?${new URLSearchParams({ add: id })}`, { method: "POST", headers: { "x-vibegarden-visual": live.visual.token } });
    let stop = null, pages = null;
    const rec = record("between", (msg) => {
      stop = msg.changes?.stops?.find((one) => one.id === id) ?? stop;
      pages = msg.comparisons?.pages?.[id] ?? pages;
      return stop?.state === "ready";
    });
    const timer = setTimeout(rec.stop, LIMIT);
    await rec.done;
    clearTimeout(timer);
    report.between = { gaps: gaps.map(({ n }) => n), status: res.status, state: stop?.state ?? null, why: stop?.why ?? null, s: +((Date.now() - start) / 1000).toFixed(1), pages };
    console.log(`\n== One between, asked for\n${JSON.stringify(report.between)}`);
  }
}

if (flag("--warm")) {
  await waitFor(/The app is running at/);
  const marker = said.length;
  child.kill("SIGUSR2");
  const again = await new Promise((done) => onLine((text) => { const tail = text.slice(marker); if (/running again|didn't start again/.test(tail)) done(/running again/.test(tail)); }));
  if (!again) { console.error("The dev server didn't start again."); stop(1); }
  const start = Date.now();
  report.warm = show("Started again on what it kept", await pass("warm", () => start), start);
  report.loadAfterWarm = load();
}

try { writeFileSync(join(dir, "signin-log.jsonl"), readFileSync(join(output, "signin", "log.jsonl"))); } catch {}
writeFileSync(join(dir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(`\nLoad average at the end: ${load()}. Report: ${join(dir, "report.json")}`);
stop(0);
