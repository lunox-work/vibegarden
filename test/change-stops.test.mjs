// The five changes a garden shows and builds (src/change-stops.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { counts, pickStops, placesOf, stopCommit } from "../src/change-stops.mjs";

// n changes, newest first: #n is the newest and #1 the first
const change = (i, more = {}) => ({ id: `#${i}`, kind: "commit", pages: ["/"], files: [{ path: "src/App.tsx" }], ...more });
const history = (n) => Array.from({ length: n }, (_, i) => change(n - i));
const numbers = (picked) => picked.ids.map((id) => Number(id.slice(1)));

test("the newest, the first and three between, by place; all of them where there are five or fewer", () => {
  assert.deepEqual(numbers(pickStops(history(41))), [41, 31, 21, 11, 1]);
  assert.deepEqual([0, 1, 2, 4, 5].map((n) => numbers(pickStops(history(n)))), [[], [1], [2, 1], [4, 3, 2, 1], [5, 4, 3, 2, 1]]);
  for (let n = 5; n < 60; n++) assert.equal(new Set(placesOf(n)).size, 5, `${n} changes give five places`);
  assert.deepEqual(pickStops(null).ids, []);
});

test("only a change that touched a page or a behaviour example counts: not one with neither, nor one of files nothing is drawn from", () => {
  assert.deepEqual([change(1), change(1, { pages: [], pagesBehind: ["/a"] }), change(1, { pages: [] }), change(1, { pages: [], logic: [{ key: "fee" }] }), change(1, { files: [{ path: "docs/a.md" }, { path: "src/a.test.ts" }] })].map(counts), [true, true, false, true, false]);
  const list = history(7);
  list[0] = change(7, { pages: [] });
  list[6] = change(1, { files: [{ path: "README.md" }] });
  assert.deepEqual(numbers(pickStops(list)), [6, 5, 4, 3, 2]);
});

test("a new change moves the newest alone, until the history has grown by a quarter or lost a pick", () => {
  const first = pickStops(history(41));
  const later = pickStops(history(51), { held: first });
  assert.deepEqual([numbers(later), later.of], [[51, 31, 21, 11, 1], 41]);
  assert.deepEqual(numbers(pickStops(history(52), { held: later })), numbers(pickStops(history(52))), "a quarter more: picked again");
  const lost = history(42).filter((c) => c.id !== "#21");
  assert.deepEqual(numbers(pickStops(lost, { held: first })), numbers(pickStops(lost)), "one gone from the history");
  assert.equal(pickStops(history(6), { held: pickStops(history(4)) }).of, 6, "fewer than five are never held");
  // The newest gone, and the next pick now the newest: five apart again
  assert.equal(new Set(pickStops(history(31), { held: first }).ids).size, 5);
});

test("one that looks the same gives its place to a neighbour, the older first, two at most (three for the newest) and never past the next stop", () => {
  const list = history(41), pick = (...alike) => pickStops(list, { alike: new Set(alike.map((i) => `#${i}`)) });
  assert.deepEqual(numbers(pick(31)), [41, 30, 21, 11, 1]);
  assert.deepEqual(numbers(pick(31, 30)), [41, 32, 21, 11, 1]);
  assert.deepEqual(numbers(pick(31, 30, 32)), [41, 31, 21, 11, 1], "after two, the first pick stays");
  assert.deepEqual([numbers(pick(41, 40, 39)), numbers(pick(41, 40, 39, 38))], [[38, 31, 21, 11, 1], [41, 31, 21, 11, 1]], "after three, the newest");
  assert.deepEqual(numbers(pick(41, 1)), [40, 31, 21, 11, 2], "the newest gives way to an older one, the first to a newer");
  assert.deepEqual(numbers(pickStops(history(5), { alike: new Set(["#3"]) })), [5, 4, 3, 2, 1], "no neighbour to take it");
  // The picks themselves are what is held, not who stands in for them
  const swapped = pick(31);
  assert.deepEqual(numbers(pickStops(history(42), { held: swapped })), [42, 31, 21, 11, 1]);
});

test("the neighbour whose code changed most of what is drawn goes first, one that changed the packages last, and the newest's is the next newest whatever it changed", () => {
  const drawn = { "#29": 4, "#33": 80, "#36": 200, "#25": 300, "#24": 900, "#40": 1, "#39": 500 }, list = history(41);
  const pick = (alike, changes = list) => pickStops(changes, { alike: new Set(alike.map((i) => `#${i}`)), weight: (id) => drawn[id] ?? 0 });
  assert.deepEqual(numbers(pick([31])), [41, 25, 21, 11, 1], "of the six on each side");
  assert.deepEqual(numbers(pick([31, 25])), [41, 36, 21, 11, 1]);
  assert.deepEqual(numbers(pick([41])), [40, 31, 21, 11, 1]);
  assert.deepEqual(numbers(pick([31], list.map((c) => (c.id === "#25" ? change(25, { files: [{ path: "web/package.json" }, { path: "src/App.tsx" }] }) : c)))), [41, 36, 21, 11, 1], "two sets of packages to install");
  assert.deepEqual([pick([]).near, pick([41]).near, pick([31]).near.length], [[], [], 12], "read only where a pick gave way");
});

test("two picks beside each other that both look the same never share a neighbour: still five", () => {
  const alike = new Set(["#7", "#5"]), weight = (id) => (id === "#6" ? 90 : 0);
  assert.deepEqual(numbers(pickStops(history(9), { alike, weight })), [9, 6, 4, 3, 1]);
  for (let n = 9; n < 60; n++) {
    const { ids } = pickStops(history(n)), both = new Set(ids.slice(1, 3));
    assert.equal(pickStops(history(n), { alike: both, weight: (id) => (Number(id.slice(1)) * 7919) % 101 }).ids.length, 5, `${n} changes`);
  }
});

test("the commit a stop shows: its own, the last a prompt landed in, else the newest by then", () => {
  const commits = [["c", 300], ["b", 200], ["a", 100]];
  assert.equal(stopCommit({ recipe: { commit: "x" }, at: 0 }, commits), "x");
  assert.equal(stopCommit({ landed: ["a", "b"], recipe: { base: "a" } }, commits), "b");
  assert.equal(stopCommit({ landed: [], at: new Date(250).toISOString() }, commits), "b");
  assert.equal(stopCommit({ at: new Date(50).toISOString() }, commits), null);
});
