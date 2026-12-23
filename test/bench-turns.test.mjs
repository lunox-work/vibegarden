// What scripts/bench-turns.mjs makes of its runs: when a difference is clear,
// and whether two runs came to the same
import assert from "node:assert/strict";
import { test } from "node:test";
import { table, timesOf, turns, unlike, verdict } from "../scripts/bench-turns.mjs";

const run = (ms, states = { "/": "ready" }, showing = [ms / 2]) => ({
  results: [{ round: "ahead", id: "a1", outcome: { state: "done" }, states }, { round: "ahead-total", ms, showing }],
  totals: [{ name: "opening", ms: ms / 10, n: 2 }],
});

test("a difference is clear only where every run of one beats every run of the other, three each", () => {
  assert.deepEqual(verdict([10, 12, 11], [5, 6, 7]), { was: 11, now: 6, change: 6 / 11 - 1, clear: true });
  assert.equal(verdict([10, 12, 11], [5, 6, 10]).clear, false, "one as slow as the old");
  assert.equal(verdict([5, 6, 7], [10, 12, 11]).clear, true, "slower is as clear");
  assert.equal(verdict([10, 12], [5, 6]).clear, false, "two runs say nothing");
  assert.equal(verdict([undefined], [5]), null, "nothing to hold it against");
});

test("old and new take turns at going first", () => {
  assert.deepEqual(turns(3), [["old", "new"], ["new", "old"], ["old", "new"]]);
});

test("a run that came to something else is told, whatever order its pages came in", () => {
  assert.deepEqual(unlike(run(1, { "/": "ready", "/a": "same" }), run(2, { "/a": "same", "/": "ready" })), []);
  assert.deepEqual(unlike(run(1, { "/": "same" }), run(2)), ["a1: done, / ready → done, / same"]);
  assert.deepEqual(unlike({ results: [], totals: [] }, run(2)), ["a1: done, / ready → nothing"], "a change one never came to");
});

test("the table gives the median, the spread and whether it is clear, and leaves out what no run had", () => {
  const runs = [["old", 10000], ["new", 5000], ["new", 6000], ["old", 12000], ["old", 11000], ["new", 7000]].map(([which, ms]) => ({ which, run: run(ms) }));
  assert.equal(timesOf(run(4000))["first to show"], 2000);
  assert.deepEqual(table(runs).split("\n").slice(2), [
    "| all of it | 11.0 s (10.0–12.0) | 6.0 s (5.0–7.0) | -45% | faster |",
    "| first to show | 5.5 s (5.0–6.0) | 3.0 s (2.5–3.5) | -45% | faster |",
    "| · opening | 1.1 s (1.0–1.2) | 0.6 s (0.5–0.7) | -45% | faster |",
  ]);
});
