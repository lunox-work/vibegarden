// What the sign-in logs say: how often each way in got a user in, by way
// and by stack, with the reasons and the median time, read from the
// given output folders' signin/log.jsonl (src/signin-report.mjs).
//
//   npm run signin-report -- [out…]     (every ~/.vibegarden/<name> by default)
//
// It prints nothing a log holds of an app or a person: no path, folder,
// account, cookie, page or app name. A way, a stack and a reason are each
// printed only as one of a fixed list of names, and anything else as
// "other". A development script, not a CLI command.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (E7)
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PROFILE_NAMES } from "../src/app-profile.mjs";
import { waysOf } from "../src/demo/open.mjs";
import { SIGNIN_LOG, WAYS } from "../src/signin-report.mjs";

// Every way a row may name: the real ones, the demo login's, and the app's
// own dev sign-in (dev)
const KNOWN_WAYS = new Set([...Object.keys(WAYS), ...waysOf({ standIn: true, server: { draws: false } }).map((w) => w.name), "copy", "dev"]);
// The outcomes the log writes (src/host/take.mjs, src/host/mend.mjs,
// followSaved), as they are, or as a pattern with what it names left out
const OUTCOMES = new Set(["got in", "none here", "didn't get in", "turned off", "forgotten", "someone else's", "the app isn't answering", "no page to judge it by", "took too long", "signed in, but it doesn't get in", "cancelled", "closed before a sign-in", "no sign-in in five minutes", "couldn't open", "none saved", "ran out", "the app's server kept it out: needs a private copy of the app", "can't be used in the live frame"]);
const PATTERNS = [
  [/^is an? .+'s$/, "someone else's"],
  [/^opened none of \d+ pages$/, "opened none of its pages"],
  [/^opened (\d+) of (\d+) pages$/, (m) => (m[1] === m[2] ? "opened all of its pages" : "opened some of its pages")],
];
// A reason from the fixed list, where a row has one: the plan's (E1), until
// it is read from src/signin-reasons.mjs
const REASONS = new Set(["in", "no-start", "no-install", "timed-out", "needs-dev-server", "secret-unknown", "session-not-in-db", "refused-by-server", "sign-in-page", "blank", "not-found", "no-session-here", "ran-out", "renewed", "signed-out", "control-got-in", "none", "other"]);

export const wayOf = (row) => (KNOWN_WAYS.has(row?.way) ? row.way : "other");
export function reasonOf(row) {
  if (REASONS.has(row?.reason)) return row.reason;
  const outcome = typeof row?.outcome === "string" ? row.outcome : "";
  if (OUTCOMES.has(outcome)) return outcome;
  for (const [pattern, said] of PATTERNS) { const m = pattern.exec(outcome); if (m) return typeof said === "function" ? said(m) : said; }
  return "other";
}
// framework × sign-in library, by the names a profile gives alone
export function stackOf(row) {
  const app = row?.app;
  if (!app || typeof app !== "object") return "not read yet";
  const framework = PROFILE_NAMES.framework.find((name) => typeof app.framework === "string" && (app.framework === name || app.framework.startsWith(`${name} `) || app.framework.startsWith(`${name},`))) ?? (app.framework ? "other" : "none found");
  const lib = typeof app.library === "string" ? app.library : "";
  const library = !lib ? "none found" : lib.startsWith("its own") ? "its own session" : lib.split(" and ").map((part) => (PROFILE_NAMES.library.includes(part) ? part : "other")).join(" and ");
  return `${framework} × ${library}`;
}
// How many tries a row stands for: the same answer again is written only
// when its count n doubles (1, 2, 4, 8…), so a row with n stands for those
// since the one before it
const triesOf = (row) => { const n = Number.isInteger(row?.n) && row.n > 0 ? row.n : 1; return n === 1 ? 1 : Math.floor(n / 2); };
const STATES = ["in", "demo", "no", "off"];

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// The rows of every folder's log, and how many lines couldn't be read
export async function readLogs(folders) {
  const rows = [];
  let unread = 0, logs = 0;
  for (const folder of folders) {
    const text = await readFile(join(folder, SIGNIN_LOG), "utf8").catch(() => null);
    if (text === null) continue;
    logs++;
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try { const row = JSON.parse(line); if (row && typeof row === "object") rows.push(row); else unread++; } catch { unread++; }
    }
  }
  return { rows, unread, logs };
}

// Each group: { tries, in, demo, no, off, median (ms, of the tries that
// took any time), reasons: [[reason, tries]] most first }
export function summarize(rows) {
  const group = (key) => {
    const by = new Map();
    for (const row of rows) {
      const name = key(row), g = by.get(name) ?? { tries: 0, in: 0, demo: 0, no: 0, off: 0, ms: [], reasons: new Map() }, n = triesOf(row);
      by.set(name, g);
      g.tries += n;
      if (STATES.includes(row.state)) g[row.state] += n;
      if (Number.isFinite(row.ms) && row.ms > 0) g.ms.push(row.ms);
      const reason = reasonOf(row);
      g.reasons.set(reason, (g.reasons.get(reason) ?? 0) + n);
    }
    return [...by].map(([name, g]) => ({ name, tries: g.tries, in: g.in, demo: g.demo, no: g.no, off: g.off, median: median(g.ms), reasons: [...g.reasons].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)) }))
      .sort((a, b) => b.tries - a.tries || (a.name < b.name ? -1 : 1));
  };
  return { tries: rows.reduce((sum, row) => sum + triesOf(row), 0), byWay: group(wayOf), byStack: group(stackOf) };
}

const took = (ms) => (ms == null ? "–" : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const share = (n, of) => (of ? `${Math.round((100 * n) / of)}%` : "–");
export function formatReport({ tries, byWay, byStack }, { logs = 0, unread = 0 } = {}) {
  const lines = [`Sign-in logs: ${logs} read, ${tries} tries${unread ? `, ${unread} lines unread` : ""}.`, "A row repeated with the same answer stands for the tries since the one before it. Got in counts real sign-ins alone: a demo login is never in."];
  const section = (title, groups) => {
    lines.push("", title);
    if (!groups.length) { lines.push("  none"); return; }
    for (const g of groups) {
      const got = [g.in && `${g.in} in`, g.demo && `${g.demo} opened by a demo login`, g.no && `${g.no} not`, g.off && `${g.off} not tried`].filter(Boolean).join(", ");
      lines.push(`  ${g.name}: ${g.tries} tries, ${got || "none finished"}; got in ${share(g.in, g.tries)}; median ${took(g.median)}`);
      lines.push(`    ${g.reasons.map(([reason, n]) => `${reason} ${n}`).join(" · ")}`);
    }
  };
  section("By way", byWay);
  section("By stack", byStack);
  return lines.join("\n");
}

// Every output folder in ~/.vibegarden: those named for an app, not the
// saved sign-ins' (.sessions)
async function outputFolders() {
  const root = join(homedir(), ".vibegarden");
  return (await readdir(root, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && !d.name.startsWith(".")).map((d) => join(root, d.name));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const given = process.argv.slice(2).filter((a) => a !== "--");
  const folders = given.length ? given.map((f) => resolve(f)) : await outputFolders();
  const { rows, unread, logs } = await readLogs(folders);
  console.log(formatReport(summarize(rows), { logs, unread }));
}
