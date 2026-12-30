// The five changes a garden shows and builds (src/change-stops.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { counts, fixedStops, gapsOf, pickStops, placesOf, stopCommit } from "../src/change-stops.mjs";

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
  // The code behind the pages counts, on a page or on none; a script nothing reaches doesn't
  const behind = (path, more) => counts(change(1, { pages: [], files: [{ path }], ...more }));
  assert.deepEqual([behind("api/webhooks/pay.ts", { parts: [{ kind: "api", name: "/api/webhooks/pay" }] }), behind("src/lib/price.ts", { shared: ["src/lib/price.ts"] }), ...["middleware.ts", "apps/web/proxy.ts", ".env.example", "vercel.json", "drizzle/0001_due.sql", "scripts/seed.ts"].map((path) => behind(path))], [true, true, true, true, true, true, true, false]);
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
  const drawn = { "#31": 30, "#29": 4, "#33": 80, "#36": 200, "#25": 300, "#24": 900, "#40": 1, "#39": 500 }, list = history(41);
  const pick = (alike, changes = list) => pickStops(changes, { alike: new Set(alike.map((i) => `#${i}`)), weight: (id) => drawn[id] ?? 0 });
  assert.deepEqual(numbers(pick([31])), [41, 25, 21, 11, 1], "of the six on each side");
  assert.deepEqual(numbers(pick([31, 25])), [41, 36, 21, 11, 1]);
  assert.deepEqual(numbers(pick([41])), [40, 31, 21, 11, 1]);
  assert.deepEqual(numbers(pick([31], list.map((c) => (c.id === "#25" ? change(25, { files: [{ path: "web/package.json" }, { path: "src/App.tsx" }] }) : c)))), [41, 36, 21, 11, 1], "two sets of packages to install");
  assert.deepEqual([pick([]).near, pick([41]).near, pick([31]).near.length], [[], [], 12], "read only where a pick gave way");
});

test("a pick between that changed next to nothing of what is drawn gives its place to one close by that changed far more, unopened; never the newest, the first, a prompt or one whose code isn't read", () => {
  const drawn = { "#61": 0, "#46": 3, "#48": 90, "#44": 400, "#50": 900, "#31": 30, "#30": 500, "#16": 0, "#17": 59, "#1": 0, "#2": 900 }, list = history(61);
  const pick = (more = {}, changes = list, how = {}) => pickStops(changes, { weight: (id) => ({ ...drawn, ...more })[id] ?? 0, ...how });
  assert.deepEqual(numbers(pickStops(list)), [61, 46, 31, 16, 1], "none of them read yet");
  assert.deepEqual(numbers(pick()), [61, 44, 31, 16, 1], "a quarter of the way to the next stop at most; the others changed enough, or have nothing far bigger close by");
  assert.deepEqual(pick().slight.slice(0, 7), ["#46", "#45", "#47", "#44", "#48", "#43", "#49"]);
  assert.equal(pick().slight.length, 21);
  assert.deepEqual(numbers(pick({}, list, { alike: new Set(["#44"]) })), [61, 48, 31, 16, 1], "one that looks the same is no stand-in");
  assert.deepEqual(numbers(pick({}, list, { alike: new Set(["#44", "#48"]) })), [61, 46, 31, 16, 1], "after two, the pick itself is opened after all");
  assert.deepEqual(numbers(pick({}, list.map((c) => (c.id === "#46" ? change(46, { kind: "prompt" }) : c)))), [61, 46, 31, 16, 1]);
  assert.deepEqual(numbers(pick({}, list.map((c) => (c.id === "#44" ? change(44, { files: [{ path: "package.json" }, { path: "src/App.tsx" }] }) : c)))), [61, 48, 31, 16, 1], "not one with packages of its own to install");
  assert.deepEqual([pick().base, pick().of], [["#61", "#46", "#31", "#16", "#1"], 61], "the picks held are those by place");
  assert.deepEqual(pickStops(history(12), { weight: (id) => (id === "#9" ? 900 : 0) }).slight, [], "in a short history they stay where they are");
});

test("two picks beside each other that both look the same never share a neighbour: still five", () => {
  const alike = new Set(["#7", "#5"]), weight = (id) => (id === "#6" ? 90 : 0);
  assert.deepEqual(numbers(pickStops(history(9), { alike, weight })), [9, 6, 4, 3, 1]);
  for (let n = 9; n < 60; n++) {
    const { ids } = pickStops(history(n)), both = new Set(ids.slice(1, 3));
    for (const by of [101, 37]) {
      const found = numbers(pickStops(history(n), { alike: both, weight: (id) => (Number(id.slice(1)) * 7919) % by }));
      assert.equal(found.length, 5, `${n} changes`);
      assert.deepEqual(found, [...found].sort((a, b) => b - a), `${n} changes: newest first`);
    }
  }
});

test("the commit a stop shows: its own, the last a prompt landed in, else the newest by then", () => {
  const commits = [["c", 300], ["b", 200], ["a", 100]];
  assert.equal(stopCommit({ recipe: { commit: "x" }, at: 0 }, commits), "x");
  assert.equal(stopCommit({ landed: ["a", "b"], recipe: { base: "a" } }, commits), "b");
  assert.equal(stopCommit({ landed: [], at: new Date(250).toISOString() }, commits), "b");
  assert.equal(stopCommit({ at: new Date(50).toISOString() }, commits), null);
});

test("once fixed the five stay and every counted change made since is listed before them; one that looks the same is left out but for a prompt; none left, they are picked afresh", () => {
  const dated = (c) => ({ ...c, at: new Date(Date.UTC(2026, 0, Number(c.id.slice(1)))).toISOString() });
  const five = ["#9", "#7", "#5", "#3", "#1"], list = [change(12, { kind: "prompt" }), change(11), change(10, { pages: [] }), ...history(9)].map(dated);
  assert.deepEqual(fixedStops(list, five), ["#12", "#11", ...five]);
  assert.deepEqual(fixedStops(list, five, new Set(["#12", "#11", "#5"])), ["#12", ...five]);
  assert.deepEqual(fixedStops(list.filter((c) => c.id !== "#9"), five, new Set(), dated(change(9)).at), ["#12", "#11", "#7", "#5", "#3", "#1"], "the newest of the five gone: #8, older than it was, isn't taken for made since");
  assert.equal(fixedStops(history(3), ["#x"]), null);
});

test("a change that only took pages away counts, and a page of the app's own called Tests is no test", () => {
  assert.equal(counts(change(1, { pages: [], gone: ["app/old/page.tsx"], files: [{ path: "app/old/page.tsx" }] })), true);
  assert.equal(counts(change(1, { pages: ["/tests"], files: [{ path: "app/tests/page.tsx" }] })), true);
  assert.equal(counts(change(1, { pages: ["/tests"], files: [{ path: "app/tests/page.test.tsx" }] })), false);
});

test("one a person asked for stands in its place among the five, whatever it shows; gone from the history it drops out", () => {
  const five = ["#9", "#7", "#5", "#3", "#1"];
  assert.deepEqual(fixedStops(history(9), five, new Set(["#4"]), null, ["#4", "#8", "#x"]), ["#9", "#8", "#7", "#5", "#4", "#3", "#1"]);
  assert.deepEqual(fixedStops(history(11), five, new Set(["#10"]), null, ["#10"]), ["#11", "#10", ...five], "asked for among those made since, it stays too");
  assert.equal(fixedStops(history(9), ["#x"], new Set(), null, ["#4"]), null, "none of the five left: picked afresh, with nothing added");
});

test("a gap holds what counts between two listed changes and isn't known to look the same; with nothing in it there is none", () => {
  const list = history(9).map((c) => (c.id === "#8" ? change(8, { pages: [] }) : c));
  assert.deepEqual(gapsOf(list, ["#9", "#7", "#3", "#1"], new Set(["#5"])), [{ older: "#3", newer: "#7", ids: ["#6", "#4"] }, { older: "#1", newer: "#3", ids: ["#2"] }]);
  assert.deepEqual(gapsOf(list, ["#9"]), []);
  assert.deepEqual(gapsOf(null, []), []);
});
