// What one run of one app records (out/corpus/runs/<time>/<id>.json, and a
// line of it in results.jsonl), and the outcome it comes to.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pagesOf } from "../../src/pages.mjs";
import { pictureKey, stoppedAtSignin } from "../../src/pictures.mjs";
import { signinReport } from "../../src/signin-report.mjs";
import { reasonFor, reasonFromWords } from "../../src/signin-reasons.mjs";

// Best first: a real sign-in, a demo login that opened every page behind a
// check, one that opened some, none
export const OUTCOMES = ["in", "demo", "some", "none", "nothing behind a check", "didn't install", "didn't start", "ran out of time", "didn't clone"];
const RANK = { in: 0, demo: 1, some: 2, none: 3 };

// A user's outcome by what got in and how much of it. One that opened none
// of its pages is none, whatever got in: a sign-in counts by what it showed
export function userOutcome({ got, opened, of }) {
  if (!(opened > 0)) return "none";
  if (got === "in") return "in";
  if (got === "demo") return opened >= of ? "demo" : opened > 0 ? "some" : "none";
  return opened > 0 && got ? "some" : "none";
}

// The reason (src/signin-reasons.mjs) of an app that never got as far as
// a garden, or had nothing to try
export const STOPPED_REASON = { "didn't clone": "no-clone", "didn't install": "no-install", "didn't start": "no-start", "ran out of time": "timed-out", "nothing behind a check": "nothing-behind-a-check" };

// The app's: the best of its users', or why there was nothing to try.
// stopped: "didn't clone", "didn't install" or "didn't start", for an app
// that never got as far as a garden
export function appOutcome({ stopped = null, late = false, visitor = null, users = [] }) {
  if (stopped) return stopped;
  const best = users.map((u) => u.outcome).filter((o) => o in RANK).sort((a, b) => RANK[a] - RANK[b])[0] ?? null;
  if (late && (!best || best === "none")) return "ran out of time";
  if (!visitor?.stopped && (!best || best === "none")) return "nothing behind a check";
  return best ?? "none";
}

// A run fails, whatever else happened, when a control wasn't refused or the
// made-up backend heard a write or the demo token
export function runFailures({ controls = null, sent = null }) {
  const wrong = [];
  for (const [name, said] of Object.entries(controls ?? {})) if (said !== "refused" && said !== null) wrong.push(`control ${name}: ${said}`);
  if (sent?.writes) wrong.push(`the backend heard ${sent.writes} write${sent.writes === 1 ? "" : "s"}${sent.written?.length ? `: ${sent.written.slice(0, 3).map((w) => `${w.method} ${w.path}${w.from ? ` from ${w.from === "server" ? "the app's server" : "a browser"}` : ""}`).join(", ")}${sent.written.length > 3 ? " and more" : ""}` : ""}`);
  if (sent?.demoToken) wrong.push(`the backend heard the demo token ${sent.demoToken} time${sent.demoToken === 1 ? "" : "s"}`);
  return wrong;
}

// Part B's log, where the garden wrote one: one row a line
export async function readSigninLog(out) {
  const text = await readFile(join(out, "signin", "log.jsonl"), "utf8").catch(() => null);
  if (!text) return null;
  return text.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

const tryRow = (t) => ({ way: t.way, outcome: t.outcome, why: t.why ?? null, reason: t.reason ?? reasonFor(t), ms: t.ms ?? (t.end && t.at ? t.end - t.at : null), ...(t.n > 1 ? { n: t.n } : {}) });

// Why a user that didn't get in, or got into some, came out as it did:
// { reason, why }, reason from the list, why its words. The pages it
// missed first, then its demo login's answer, then its last try's
export function userReason(user) {
  if (user.outcome === "in" || user.outcome === "demo") return { reason: user.outcome === "in" ? "in" : "demo", why: null };
  const missed = user.missed?.[0];
  if (user.outcome === "some" && missed) return { reason: reasonFromWords(missed.why) ?? "other", why: `opened ${user.opened} of ${user.of}; not ${missed.path}: ${missed.why}` };
  const tried = user.tried ?? [], demo = tried.find((t) => t.way === "demo" && t.outcome), last = tried.filter((t) => t.way !== "demo" && t.reason !== "in").at(-1);
  // Got in, and opened none of its pages: why those didn't open
  if (user.got === "in" && missed) return { reason: reasonFromWords(missed.why) ?? "other", why: `got in, and opened none of its ${user.of} pages; ${missed.path}: ${missed.why}` };
  const pick = demo ?? last;
  if (!pick) return { reason: "other", why: "nothing was tried" };
  return { reason: pick.reason ?? reasonFor(pick), why: [pick.outcome, pick.why].filter(Boolean).join(": ") };
}

// What the garden came to for each of its users, read off it before it
// closes: { visitor, users }. log: the tries heard (createSigninLog's view),
// file: part B's rows, where there are any
export function readGarden(garden, { log = null, file = null, plan = null } = {}) {
  const graph = garden.graph, pictures = garden.pictures ?? new Map();
  if (!graph) return { visitor: null, users: [] };
  const guest = [...pictures.values()].filter((p) => p.role === "guest" && p.status !== "sketch");
  const stoppedPaths = new Set(guest.filter((p) => stoppedAtSignin(p)).map((p) => p.path));
  const visitor = { opened: guest.filter((p) => p.status === "captured" && !p.waiting).length, stopped: stoppedPaths.size, failed: guest.filter((p) => p.status === "failed").length,
    // Where each page left a visitor (path, status, and where it landed), never what it showed
    pages: guest.map((p) => ({ path: p.path, status: p.status, ...(p.landed ? { landed: p.landed } : {}), ...(p.waiting ? { waiting: true } : {}) })).sort((a, b) => (a.path < b.path ? -1 : 1)).slice(0, 40) };
  const report = signinReport({ graph, pictures, log, plan });
  const users = report.filter((u) => u.who !== "guest" && u.kind !== "context").map((u) => {
    const role = graph.roles.find((r) => r.name === u.who);
    const pages = pagesOf(graph, u.who);
    const behind = pages.filter((p) => stoppedPaths.has(p.path)).length;
    const got = u.state === "in" ? "in" : role?.signin === "demo" || (u.state === "demo") ? "demo" : null;
    const ways = new Map();
    for (const p of pictures.values()) if (p.role === u.who && p.status === "sketch" && p.screenshot) { const w = p.copy ? "copy" : p.way; if (w) ways.set(w, (ways.get(w) ?? 0) + 1); }
    const way = got === "in" ? (role?.borrowed ? "browser" : "saved") : [...ways].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    // Of the pages a visitor was stopped at, where there are any
    const counted = behind ? pages.filter((p) => stoppedPaths.has(p.path)) : pages;
    const opened = got === "in" ? counted.filter((p) => pictures.get(pictureKey(u.who, p.path))?.status === "captured").length
      : counted.filter((p) => (role?.signin === "demo" ? p.status === "observed" : p.sketch)).length;
    const of = counted.length;
    const tried = [...(file ? file.filter((r) => r.who === u.who).map(tryRow) : u.tried.filter((t) => t.way !== "demo").map(tryRow)), ...u.tried.filter((t) => t.way === "demo").map(tryRow)];
    // The pages it didn't open, and why, a few
    const missed = u.bare.filter((b) => stoppedPaths.has(b.path) || !behind).slice(0, 5);
    const user = { who: u.who, got, way, opened, of, outcome: userOutcome({ got, opened, of }), tried, missed };
    return { ...user, ...userReason(user) };
  });
  return { visitor, users };
}
