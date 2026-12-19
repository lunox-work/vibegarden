// The report of a corpus run: how many users got in, by way, in each cell of
// the grid; each reason nothing got in, most frequent first, with the ids it
// happened on; the controls that failed; and what changed against an
// earlier run. Written as report.md beside the run.
import { REASONS, reasonWords } from "../../src/signin-reasons.mjs";
import { LIBRARIES, ROWS } from "./read.mjs";
import { STOPPED_REASON, userReason } from "./record.mjs";
import { STOPPED_AIM, scoreRows } from "./score.mjs";

const GOT = new Set(["in", "demo", "some"]);
const cellName = (r) => `${r.cell?.row ?? "other"} × ${r.cell?.library ?? "other"}`;
const short = (text, n = 140) => { const s = String(text ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

// A record from before E1 may say in for a user that opened none of its
// pages: none, as userOutcome says now
const outcomeNow = (u) => (u.opened === 0 && GOT.has(u.outcome) ? "none" : u.outcome);

// Why nothing got in for a user, in words: { reason, why }. A record from
// before reasons were kept has its reason worked out here
export function reasonOf(user) {
  if (user.reason) return { reason: user.reason, why: user.why ?? null };
  return userReason(user);
}
// Without paths or names, for grouping: "/dashboard" and "/settings" read alike
export const reasonKind = (reason) => String(reason).replace(/\/[^\s,;:)]*/g, "<page>").replace(/\b\d+\b/g, "N").replace(/\s+/g, " ").trim();

// results: one record an app (the lines of results.jsonl)
export function summarise(results) {
  const cells = {}, reasons = new Map(), controlsFailed = [], runsFailed = [], outcomes = {}, tiers = {}, inside = { apps: 0, beside: [] };
  for (const r of results) {
    // Where the garden ran: inside the dev server (init), or beside it
    // after the one inside didn't answer (init.fallback)
    if (r.inside) inside.apps++;
    if (r.init?.fallback) inside.beside.push(r.id);
    outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1;
    (tiers[r.tier] ??= []).push(r.ms ?? 0);
    const cell = cells[cellName(r)] ??= { apps: 0, users: 0, got: 0, ways: {}, outcomes: {} };
    cell.apps++;
    cell.outcomes[r.outcome] = (cell.outcomes[r.outcome] ?? 0) + 1;
    for (const [name, said] of Object.entries(r.controls ?? {})) if (said && said !== "refused") controlsFailed.push({ id: r.id, control: name, said });
    if (r.failures?.length) runsFailed.push({ id: r.id, failures: r.failures });
    // By reason, with a few of the words each came with
    const note = (reason, why) => {
      const at = reasons.get(reason) ?? reasons.set(reason, { reason, ids: new Set(), n: 0, words: new Map() }).get(reason);
      at.ids.add(r.id);
      at.n++;
      if (why) { const kind = reasonKind(short(why, 120)); at.words.set(kind, (at.words.get(kind) ?? 0) + 1); }
    };
    if (r.tier === 0 && !r.pass) { note(r.reason ?? STOPPED_REASON["nothing behind a check"], r.why); continue; }
    if (STOPPED_REASON[r.outcome] && r.outcome !== "nothing behind a check") { note(r.reason ?? STOPPED_REASON[r.outcome], r.why); continue; }
    for (const recorded of r.users ?? []) {
      const u = { ...recorded, outcome: outcomeNow(recorded) };
      cell.users++;
      if (GOT.has(u.outcome)) { cell.got++; const way = u.got === "in" ? u.way ?? "in" : u.way ?? "demo"; cell.ways[way] = (cell.ways[way] ?? 0) + 1; }
      if (u.outcome !== "in" && u.outcome !== "demo") { const { reason, why } = reasonOf(u); note(reason, why); }
    }
  }
  const timings = Object.fromEntries(Object.entries(tiers).map(([t, ms]) => { const s = [...ms].sort((a, b) => a - b); return [t, { apps: s.length, median: s[Math.floor(s.length / 2)], max: s.at(-1), total: s.reduce((a, b) => a + b, 0) }]; }));
  return {
    apps: results.length, outcomes, cells, timings,
    // A reason not on the list first: it is the list's next entry
    reasons: [...reasons.values()].map((r) => ({ reason: r.reason, n: r.n, ids: [...r.ids].sort(), words: [...r.words].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w]) => w) }))
      .sort((a, b) => (b.reason === "other") - (a.reason === "other") || b.n - a.n || (a.reason < b.reason ? -1 : 1)),
    controlsFailed, runsFailed, inside,
  };
}

// Users that got in before and don't now, and the reverse
export function compare(now, before) {
  const byKey = (rs) => new Map(rs.flatMap((r) => (r.users ?? []).map((u) => [`${r.id} ${u.who}`, outcomeNow(u)])));
  const a = byKey(before), b = byKey(now), lost = [], gained = [];
  for (const [key, was] of a) { const is = b.get(key) ?? "not run"; if (GOT.has(was) && !GOT.has(is)) lost.push({ key, was, is }); }
  for (const [key, is] of b) { const was = a.get(key) ?? "not run"; if (GOT.has(is) && !GOT.has(was)) gained.push({ key, was, is }); }
  const apps = (rs) => new Map(rs.map((r) => [r.id, r.outcome]));
  const changed = [...apps(now)].filter(([id, o]) => apps(before).has(id) && apps(before).get(id) !== o).map(([id, o]) => ({ id, was: apps(before).get(id), is: o }));
  return { lost, gained, changed };
}

// Where a cell is in the grid: by stack, then sign-in library
const gridIndex = (cell) => { const [row, lib] = cell.split(" × "); return ROWS.indexOf(row) * 100 + LIBRARIES.indexOf(lib); };
const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");

export function reportText(summary, { run, against = null, diff = null, score = null, check = null } = {}) {
  const lines = [`# Corpus run ${run}`, "", `${summary.apps} apps. Outcomes: ${Object.entries(summary.outcomes).sort((a, b) => b[1] - a[1]).map(([o, n]) => `${o} ${n}`).join(", ") || "none"}.`, ""];
  lines.push("## Users that got in, by cell", "");
  const used = ROWS.flatMap((row) => LIBRARIES.map((lib) => `${row} × ${lib}`)).filter((c) => summary.cells[c]);
  lines.push(table(["cell", "apps", "users", "got in", "by way", "app outcomes"], used.map((c) => { const x = summary.cells[c]; return [c, x.apps, x.users, x.got, Object.entries(x.ways).map(([w, n]) => `${w} ${n}`).join(", ") || "–", Object.entries(x.outcomes).map(([o, n]) => `${o} ${n}`).join(", ")]; })), "");
  lines.push("## The score, by cell", "", score ? "Beside the last accepted score (test/corpus/score.json) and the plan's aim." : "No score accepted yet: `report --accept` keeps this run's.", "");
  lines.push(table(["cell", "users", "got in", "by way", "score", "aim", "met"], scoreRows(summary, score).sort((a, b) => gridIndex(a.cell) - gridIndex(b.cell)).map((r) => [r.cell, r.users, r.got, Object.entries(r.ways).map(([w, n]) => `${w} ${n}`).join(", ") || "–", r.score ?? "–", r.aim, r.met === null ? "–" : r.met ? "yes" : "no"])), "");
  const stopped = ["didn't install", "didn't start", "ran out of time"].reduce((n, o) => n + (summary.outcomes[o] ?? 0), 0);
  lines.push(`Apps that ${STOPPED_AIM.label}: ${stopped}${score ? ` (score ${score.stopped})` : ""}; aim ${STOPPED_AIM.most} at most.`, "");
  if (summary.inside?.apps || summary.inside?.beside.length) lines.push(`The garden inside the app's dev server: ${summary.inside.apps} apps. Beside it, where the one inside didn't answer: ${summary.inside.beside.length}${summary.inside.beside.length ? ` (${summary.inside.beside.join(" ")})` : ""}.`, "");
  if (check) lines.push(check.length ? `**Check failed:** ${check.join("; ")}.` : "Check: the run holds its score.", "");
  lines.push("## Why nothing got in, most frequent first", "");
  const cellText = (t) => String(t).replaceAll("|", "\\|");
  lines.push(summary.reasons.length ? table(["n", "reason", "what it means", "its words, most frequent first", "ids"], summary.reasons.map((r) => [r.n, r.reason, Object.hasOwn(REASONS, r.reason) ? reasonWords(r.reason) : "not on the list", cellText(r.words.join("; ")) || "–", r.ids.join(" ")])) : "Nothing.", "");
  lines.push("## Controls", "");
  lines.push(summary.controlsFailed.length ? table(["id", "control", "answer"], summary.controlsFailed.map((c) => [c.id, c.control, c.said])) : "Every control was refused.", "");
  if (summary.runsFailed.length) lines.push("## Runs that failed", "", table(["id", "why"], summary.runsFailed.map((r) => [r.id, r.failures.join("; ")])), "");
  lines.push("## Timings", "", table(["tier", "apps", "median s", "longest s", "all s"], Object.entries(summary.timings).map(([t, x]) => [t, x.apps, (x.median / 1000).toFixed(1), (x.max / 1000).toFixed(1), (x.total / 1000).toFixed(0)])), "");
  if (diff) {
    lines.push(`## Against ${against}`, "");
    if (!diff.lost.length && !diff.gained.length && !diff.changed.length) lines.push("Nothing changed.", "");
    if (diff.lost.length) lines.push("Got in before, not now:", "", ...diff.lost.map((d) => `- ${d.key}: ${d.was} → ${d.is}`), "");
    if (diff.gained.length) lines.push("Got in now, not before:", "", ...diff.gained.map((d) => `- ${d.key}: ${d.was} → ${d.is}`), "");
    if (diff.changed.length) lines.push("Apps whose outcome changed:", "", ...diff.changed.map((d) => `- ${d.id}: ${d.was} → ${d.is}`), "");
  }
  return `${lines.join("\n").trim()}\n`;
}
