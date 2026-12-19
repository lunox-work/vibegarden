// Last time's way first: the way that opened a user's pages is tried ahead
// of the usual order, only the order changes, and one that no longer opens
// them is forgotten and the usual order walked from its start
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LAST_WAYS, lastWays, probeWays } from "../src/signin-ways.mjs";

const ALL = ["answers", "inside", "soft", "declared", "fuller"].map((name) => ({ name }));
// A user whose pages each way opens so many of, out of 3, its tries counted
// as the pictures cache them: once a way, however often asked
const app = (opens) => {
  const asked = [], seen = new Map();
  const tryWay = async (way) => {
    asked.push(way.name);
    if (!seen.has(way.name)) seen.set(way.name, { good: opens[way.name] ?? 0, full: (opens[way.name] ?? 0) === 3 });
    return seen.get(way.name);
  };
  return { asked, tryWay, tried: () => [...seen.keys()] };
};
const names = (got) => got.tally.map((x) => [x.way.name, x.good]);

test("the way that opened the pages last time is tried first, and alone when it still opens them all", async () => {
  const usual = app({ soft: 3, fuller: 3 });
  const before = await probeWays(ALL, null, usual.tryWay);
  assert.deepEqual(usual.asked, ["answers", "inside", "soft"]);
  assert.equal(before.remembered, null);
  const again = app({ soft: 3, fuller: 3 });
  const got = await probeWays(ALL, "soft", again.tryWay);
  assert.deepEqual(again.asked, ["soft"]);
  assert.equal(got.remembered, "kept");
  assert.deepEqual(names(got), [["soft", 3]]);
  // A way this app doesn't have (its server, in an app without one) is no order
  const other = app({ soft: 3 });
  assert.equal((await probeWays(ALL, "server", other.tryWay)).remembered, null);
  assert.deepEqual(other.asked, ["answers", "inside", "soft"]);
  // Stopped meanwhile: no answer, nothing to learn or forget
  assert.equal(await probeWays(ALL, "soft", async () => null), null);
});

test("a remembered way that no longer opens them all is forgotten, and the usual order decides as if it never was", async () => {
  const opens = { soft: 1, declared: 3 };
  const usual = await probeWays(ALL, null, app(opens).tryWay);
  const after = app(opens), got = await probeWays(ALL, "soft", after.tryWay);
  assert.equal(got.remembered, "failed");
  assert.deepEqual(after.asked, ["soft", "answers", "inside", "soft", "declared"]);
  assert.deepEqual(after.tried(), ["soft", "answers", "inside", "declared"], "each way opened once");
  assert.deepEqual(names(got), names(usual));
});

test("the ways are kept beside the sign-in log, privately, learned and forgotten", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "vibegarden-ways-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const file = join(out, LAST_WAYS), ways = lastWays(file);
  assert.equal(await ways.first("member"), null);
  ways.learn("member", "inside");
  ways.learn("admin", "soft");
  ways.learn("admin", "not a way!");
  assert.equal(await ways.first("member"), "inside");
  assert.equal(await ways.first("admin"), "soft");
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.equal((await stat(join(out, "signin"))).mode & 0o777, 0o700);
  ways.forget("member");
  assert.equal(await ways.first("member"), null);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), { admin: "soft" });
  // Read afresh each time: another garden's, or one spoilt, is no way
  await writeFile(file, "[1,2]");
  assert.equal(await ways.first("admin"), null);
  await writeFile(file, JSON.stringify({ admin: 3, member: "inside" }));
  assert.equal(await ways.first("admin"), null);
  assert.equal(await ways.first("member"), "inside");
  await ways.clear();
  await assert.rejects(stat(file));
  assert.equal(await ways.first("member"), null);
});
