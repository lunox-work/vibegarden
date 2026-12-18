// What the sign-in logs say (scripts/signin-report.mjs): by way and by
// stack, how often each got in, its reasons and its median time, and never
// a path, account, cookie, page or app name from a log
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatReport, readLogs, summarize } from "../scripts/signin-report.mjs";
import { SIGNIN_LOG } from "../src/signin-report.mjs";

const MARK = "zq7marked";
const next = { framework: "Next.js 15, App Router", renders: "on the server (SSR)", library: "Auth.js", checked: "on the server, in 2 places", database: "Postgres" };
const row = (extra) => ({ at: "2026-12-19T10:00:00.000Z", ms: 1000, who: "member", way: "browser", state: "no", outcome: "didn't get in", why: null, pages: [], n: 1, app: next, ...extra });

async function folders(t, logs) {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-logs-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return Promise.all(logs.map(async (lines, i) => {
    const out = join(root, `${MARK}-out-${i}`);
    await mkdir(join(out, "signin"), { recursive: true });
    await writeFile(join(out, SIGNIN_LOG), lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") + "\n");
    return out;
  }));
}

test("the logs are counted by way and by stack, with their reasons and median time", async (t) => {
  const dirs = await folders(t, [
    [row({ state: "in", outcome: "got in", ms: 1000 }), row({ ms: 3000 }), row({ ms: 3000, n: 2 }), row({ ms: 3000, n: 4 })],
    [row({ way: "saved", state: "in", outcome: "got in", ms: 0, app: { framework: "Vite 6, React", library: "Supabase Auth" } }), row({ way: "inside", state: "demo", outcome: "opened 3 of 3 pages", ms: 0, app: null }), "not json"],
  ]);
  const { rows, unread, logs } = await readLogs([...dirs, join(dirs[0], "missing")]);
  assert.equal(logs, 2);
  assert.equal(unread, 1);
  const { tries, byWay, byStack } = summarize(rows);
  // n 1, 2, 4: the tries since the row before, 1 + 1 + 2
  assert.equal(tries, 1 + 4 + 1 + 1);
  const browser = byWay.find((g) => g.name === "browser");
  assert.deepEqual([browser.tries, browser.in, browser.no, browser.median], [5, 1, 4, 3000]);
  assert.deepEqual(browser.reasons, [["didn't get in", 4], ["got in", 1]]);
  assert.equal(byWay.find((g) => g.name === "saved").median, null, "no time taken, none said");
  assert.deepEqual(byWay.find((g) => g.name === "inside").reasons, [["opened all of its pages", 1]]);
  assert.deepEqual(byStack.map((g) => [g.name, g.tries]), [["Next.js × Auth.js", 5], ["Vite × Supabase Auth", 1], ["not read yet", 1]]);
  const said = formatReport({ tries, byWay, byStack }, { logs, unread });
  assert.match(said, /browser: 5 tries, 1 in, 4 not; got in 20%; median 3\.0 s/);
  assert.match(said, /inside: 1 tries, 1 opened by a demo login; got in 0%/);
});

test("nothing a log holds of the app or a person is ever printed", async (t) => {
  const marked = (s) => `${s}-${MARK}`;
  const dirs = await folders(t, [[
    row({ who: marked("member"), why: `/${MARK}/home: sent to /login; it holds ${MARK}_session`, pages: [{ path: `/${MARK}`, why: MARK }], app: { framework: marked("Next.js"), library: `its own session, in a cookie (${MARK})`, database: MARK, checked: MARK, renders: MARK } }),
    row({ way: marked("browser"), outcome: `is a ${MARK}'s`, app: { framework: `Next.js 15, ${MARK}`, library: `Clerk and ${MARK}` } }),
    row({ outcome: `opened /${MARK}`, reason: `${MARK} reason`, state: MARK }),
    row({ outcome: MARK, reason: MARK.toUpperCase(), app: MARK }),
  ]]);
  const { rows, unread, logs } = await readLogs(dirs);
  const said = formatReport(summarize(rows), { logs, unread });
  assert.doesNotMatch(said, new RegExp(MARK, "i"));
  assert.match(said, /someone else's/);
  assert.match(said, /other × its own session: 1 tries/);
  assert.match(said, /Next\.js × Clerk and other: 1 tries/);
});
