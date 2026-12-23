// The order comparisons ahead open versions in (src/change-walk.mjs): by
// version, the likeliest to show something first and then in the history's
// order, those needing an install after the rest
import assert from "node:assert/strict";
import { test } from "node:test";
import { createGate, installOrder, mayInstall, nextVisit, placeOf, visitsOf, walkOrder } from "../src/change-walk.mjs";

// Three changes one after the other, newest first: c0 from v2 to v3, c1
// from v1 to v2, c2 from v0 to v1. A change's before is the next one's after
const v = Object.fromEntries(["v0", "v1", "v2", "v3"].map((key) => [key, { key, rev: key }]));
const job = (id, before, after, path = "/") => ({ id, path, versions: [v[before], v[after]] });
const jobs = { c0: job("c0", "v2", "v3"), c1: job("c1", "v1", "v2"), c2: job("c2", "v0", "v1") };
const want = (j, side, key = `${j.id} ${j.path} ${side}`) => ({ key, version: j.versions[side === "before" ? 0 : 1], job: j });
const at = (place, likely = 1) => ({ place, likely });
const where = { c0: at(0, 2), c1: at(1, 0), c2: at(2, 1) };

test("a version two changes share is one visit, put where the newer change has it", () => {
  // The same page of v2: as c0's before and as c1's after, one capture
  const wants = [want(jobs.c0, "after"), want(jobs.c0, "before", "v2 /"), want(jobs.c1, "after", "v2 /"), want(jobs.c1, "before")];
  const visits = visitsOf(wants, { startOf: (w) => w.version.key, at: (j) => where[j.id], installs: () => false });
  assert.deepEqual(visits.map((x) => [x.start, x.wants.length, [...x.jobs].map((j) => j.id), x.place]), [
    ["v3", 1, ["c0"], placeOf(0, "after")],
    ["v2", 1, ["c0", "c1"], placeOf(0, "before")],
    ["v1", 1, ["c1"], placeOf(1, "before")],
  ]);
  assert.equal(visits[1].likely, 0, "the likeliest change it serves");
  assert.deepEqual(visits[1].wants[0].jobs.map((j) => j.id), ["c0", "c1"], "the capture both want");
});

test("the walk goes the likeliest change first, its two sides one after the other, then by the history, newest first, and those needing an install last", () => {
  const wants = Object.values(jobs).flatMap((j) => [want(j, "before"), want(j, "after")]);
  // v0's packages aren't installed here; c1 is the likeliest to show something
  const visits = visitsOf(wants, { startOf: (w) => w.version.key, at: (j) => where[j.id], installs: (version) => version.key === "v0" });
  assert.deepEqual(walkOrder(visits).map((x) => x.start), ["v2", "v1", "v3", "v0"]);
  // All alike: the history's order
  const alike = visitsOf(wants, { startOf: (w) => w.version.key, at: (j) => ({ ...where[j.id], likely: 1 }), installs: () => false });
  assert.deepEqual(walkOrder(alike).map((x) => x.start), ["v3", "v2", "v1", "v0"]);
  const more = visitsOf([...wants, want(jobs.c1, "after", "v2 /x")], { startOf: (w) => w.version.key, at: (j) => where[j.id], installs: (version) => ["v0", "v3"].includes(version.key) });
  // The installed ones as likely to show something, as they are installed
  assert.deepEqual(walkOrder(more).map((x) => x.start), ["v2", "v1", "v0", "v3"]);
  // Installed the likeliest first: v0 serves c2 (1), v3 serves c0 (2)
  assert.deepEqual(installOrder(more).map((x) => x.start), ["v0", "v3"]);
});

test("the next visit is the first whose packages are ready, else none", () => {
  const queue = [{ start: "a", installs: true }, { start: "b", installs: true }, { start: "c", installs: false }];
  assert.equal(nextVisit(queue, new Set()), 2);
  assert.equal(nextVisit(queue, new Set(["b"])), 1);
  assert.equal(nextVisit(queue.slice(0, 2), new Set()), -1);
});

test("one heavy thing at a time, each in its turn", async () => {
  const gate = createGate(), order = [];
  const first = await gate.take();
  assert.equal(gate.held, true);
  const second = gate.take().then((release) => { order.push("second"); return release; });
  const third = gate.take().then((release) => { order.push("third"); release(); });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(order, [], "nothing while the first holds it");
  first();
  first();
  (await second)();
  await third;
  assert.deepEqual(order, ["second", "third"]);
  assert.equal(gate.held, false);
});

test("an install goes on beside a version that needs none, and else waits for the version before it to be up", () => {
  const [a, b, c] = ["a", "b", "c"].map((start) => ({ start, installs: true })), order = [a, b, c];
  assert.equal(mayInstall(2, order, { queue: [{ start: "x", installs: false }, a, b, c], up: new Set() }), true);
  assert.equal(mayInstall(0, order, { queue: order, up: new Set() }), true, "the first waits for nothing");
  assert.equal(mayInstall(1, order, { queue: order, up: new Set() }), false);
  assert.equal(mayInstall(1, order, { queue: [b, c], up: new Set(["a"]) }), true);
  assert.equal(mayInstall(2, order, { queue: [b, c], up: new Set(["a"]) }), false, "the third's not before the second's start");
});
