// The corpus's score, kept from run to run: the last accepted numbers by
// cell of the grid and by reason, in the tracked test/corpus/score.json.
// Counts only: never an app's id, name or page. report --check fails a run
// that got fewer users in for a cell than its score, one whose control got
// in, or one missing a cell the score has (unless the run was asked for
// some cells or reasons alone); report --accept writes the run's numbers
// as the new score, in a commit that says why they changed.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, E2
import { readFile, writeFile } from "node:fs/promises";

export const SCORE = new URL("./score.json", import.meta.url);

// The plan's aim for each cell: the share of its users that get in, or
// for apps that never got as far as a garden, how many at most
export const AIMS = [
  { label: "Vite × Supabase", test: (row, lib) => row === "vite" && lib === "supabase", share: 0.9 },
  { label: "Next.js × Supabase", test: (row, lib) => row === "next" && lib === "supabase", share: 1 },
  { label: "Next.js × Auth.js, Better Auth", test: (row, lib) => row === "next" && (lib === "authjs" || lib === "better-auth"), share: 0.5 },
  { label: "Next.js × Clerk", test: (row, lib) => row === "next" && lib === "clerk", share: 0.5 },
  { label: "an app's own session or token", test: (row, lib) => lib === "own-session" || lib === "own-token", share: 1 / 3 },
];
export const STOPPED_AIM = { label: "didn't start, install or finish", most: 2 };
const STOPPED = new Set(["didn't install", "didn't start", "ran out of time"]);

const split = (cell) => { const [row, lib] = cell.split(" × "); return { row, lib }; };
export const aimOf = (cell) => { const { row, lib } = split(cell); return AIMS.find((a) => a.test(row, lib)) ?? null; };
// "next:authjs" as the report names it, "next × authjs"
export const cellArg = (arg) => { const m = /^([a-z-]+):([a-z-]+)$/.exec(String(arg ?? "")); return m ? `${m[1]} × ${m[2]}` : null; };

// The numbers of a run (summarise's), as a score
export function scoreOf(summary) {
  const cells = {};
  for (const [name, c] of Object.entries(summary.cells).sort(([a], [b]) => (a < b ? -1 : 1))) cells[name] = { apps: c.apps, users: c.users, got: c.got, ways: Object.fromEntries(Object.entries(c.ways).sort(([a], [b]) => (a < b ? -1 : 1))) };
  const reasons = Object.fromEntries(summary.reasons.map((r) => [r.reason, r.n]).sort(([a], [b]) => (a < b ? -1 : 1)));
  const stopped = Object.entries(summary.outcomes).filter(([o]) => STOPPED.has(o)).reduce((n, [, k]) => n + k, 0);
  return { version: 1, apps: summary.apps, stopped, controlsFailed: summary.controlsFailed.length, cells, reasons };
}

// What is wrong with a run against the score: [] when it holds. only: the
// cells the run was asked for, where it was asked for some alone
export function checkScore(summary, score, { only = null } = {}) {
  const wrong = [];
  if (summary.controlsFailed.length) wrong.push(`a control got in on ${summary.controlsFailed.length === 1 ? "one app" : `${summary.controlsFailed.length} apps`}`);
  for (const [name, was] of Object.entries(score?.cells ?? {})) {
    const now = summary.cells[name];
    if (!now) { if (!only || only.includes(name)) wrong.push(`${name}: missing from this run (the score has ${was.apps} app${was.apps === 1 ? "" : "s"})`); continue; }
    if (now.got < was.got) wrong.push(`${name}: ${now.got} user${now.got === 1 ? "" : "s"} got in, fewer than the score's ${was.got}`);
  }
  return wrong;
}

export async function readScore(file = SCORE) {
  const text = await readFile(file, "utf8").catch(() => null);
  return text ? JSON.parse(text) : null;
}
export async function writeScore(summary, file = SCORE) {
  const score = scoreOf(summary);
  await writeFile(file, `${JSON.stringify(score, null, 2)}\n`);
  return score;
}

// By cell: users that got in, by way, beside the score's and the plan's aim
export function scoreRows(summary, score = null) {
  const names = [...new Set([...Object.keys(summary.cells), ...Object.keys(score?.cells ?? {})])].sort();
  return names.map((name) => {
    const now = summary.cells[name], was = score?.cells?.[name], aim = aimOf(name);
    const want = aim && now?.users ? Math.ceil(aim.share * now.users - 1e-9) : null;
    return { cell: name, users: now?.users ?? 0, got: now?.got ?? 0, ways: now?.ways ?? {}, score: was ? was.got : null, aim: aim ? `${aim.share === 1 ? "every user" : aim.share === 0.5 ? "half" : aim.share === 0.9 ? "9 in 10" : "a third"}${want !== null ? ` (${want})` : ""}` : "–", met: want === null ? null : (now?.got ?? 0) >= want };
  });
}
