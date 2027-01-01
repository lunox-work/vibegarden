// The order the five changes are built in (src/host/stops.mjs), with a garden
// and a visual history that only note what they are asked. Which five is
// test/change-stops.test.mjs; the comparisons themselves test/change-index.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { STOPS_FILE, createStops } from "../src/host/stops.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const until = async (ok, ms = 4000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 5))) if (ok()) return true; return ok(); };
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));
// Changes newest first, c9 … c1: with nine the stops are c9, c7, c5, c3 and c1
const change = (i, more = {}) => ({ id: `c${i}`, kind: "commit", at: new Date(Date.UTC(2026, 0, i)).toISOString(), pages: ["/"], byPage: { "/": [] }, recipe: { commit: `sha${i}` }, ...more });
const nine = Array.from({ length: 9 }, (_, i) => change(9 - i));
const FIVE = ["c9", "c7", "c5", "c3", "c1"];

function build(out, { changes = nine, full = true, garden: more = {}, visual: other = {}, shows = "ready", options = {} } = {}) {
  // log: what was asked for, in turn; finish(name): ends one of them
  const log = [], gates = new Map(), ended = new Set(), why = {}, said = [], alike = new Set();
  const gate = (name) => { log.push(name); return ended.has(name) ? Promise.resolve() : new Promise((go) => gates.set(name, go)); };
  const finish = (...names) => { for (const name of names) { ended.add(name); gates.get(name)?.(); } };
  let displace = null;
  const looks = new Map(), comparisons = { pages: {}, rules: {} };
  const garden = {
    graph: { roles: [{ name: "guest", kind: "account" }], nodes: [] }, firstLeafed: false, leafed: false, lanesPending: true,
    changes: { key: "k1", list: [], more: false, reading: false, failed: null, commits: [] },
    history: { changes, full },
    historySoFar() { return this.history; }, changesList() { return this.history?.changes.map(({ recipe, ...row }) => row) ?? []; },
    versionAhead: async (commit) => { await gate(`tree ${commit}`); return why[commit] ?? null; }, ...more,
  };
  const visual = {
    comparisons, asked: [], plan() {}, onlyAsOpened() {}, warmUp(ids) { log.push(`warm ${ids.join()}`); },
    // One at a time, as the real one: another asked for pushes out the one under way
    prefetch(wanted) {
      visual.asked.push(wanted);
      const [id] = wanted.ids;
      displace?.();
      const pushed = new Promise((go) => { displace = () => go(false); });
      looks.set(id, Promise.race([gate(`look ${id}`).then(() => { comparisons.pages[id] = { guest: { "/": shows } }; return true; }), pushed]));
      return looks.get(id);
    },
    tidy() { log.push("tidy"); },
    looked: (id) => looks.get(id) ?? Promise.resolve(false), alike: (entry) => alike.has(entry.id), ...other,
  };
  const stops = createStops({ garden, visual, out, push: () => said.push(stops.list()), lookMs: 10, ...options });
  const states = () => Object.fromEntries(stops.list().stops.map((s) => [s.id, s.why ?? s.state]));
  const rest = () => { Object.assign(garden, { firstLeafed: true, leafed: true, lanesPending: false }); stops.due(); };
  return { stops, garden, visual, comparisons, log, finish, why, said, alike, states, rest };
}
const all = (ids) => ids.flatMap((id) => [`look ${id}`, `tree sha${id.slice(1)}`]);

test("the newest is compared beside the pictures of the tree; the others wait for both, then go in turn, each one's before and after and then its tree, beside the next one's before and after", async (t) => {
  const out = await tempFolder(t, "stops", {}), { stops, visual, log, finish, states, rest, said } = build(out);
  t.after(() => stops.close());
  stops.due();
  assert.ok(await until(() => log.length));
  assert.deepEqual(log, ["look c9"], "before any picture is in");
  const { ids, early, full, role } = visual.asked[0];
  assert.deepEqual({ ids, early, full, role }, { ids: ["c9"], early: true, full: true, role: "guest" });
  assert.deepEqual(stops.ids, FIVE);
  assert.deepEqual(states(), Object.fromEntries(FIVE.map((id) => [id, "building"])), "all five are listed from the start");
  assert.deepEqual(stops.list().list.map((row) => row.id), FIVE);
  assert.ok(stops.list().list.every((row) => !("recipe" in row)), "as the viewer lists them");
  finish("look c9");
  assert.ok(await until(() => states().c9 === "ready"));
  await tick();
  assert.deepEqual(log, ["look c9"], "the tree's pictures aren't in: the second waits");
  rest();
  finish("look c9");
  assert.ok(await until(() => log.includes("look c7")));
  await tick();
  assert.ok(!log.includes("tree sha9"), "the newest's tree is the live one");
  assert.deepEqual(log.filter((l) => !l.endsWith("c9")), ["look c7"], "its tree waits until it is known to stay");
  finish("look c7");
  assert.ok(await until(() => log.includes("tree sha7")));
  assert.ok(await until(() => log.includes("look c5")), "the third is compared meanwhile");
  assert.equal(states().c7, "building", "its tree isn't in yet");
  finish("look c5");
  await tick();
  assert.ok(!log.includes("tree sha5") && !log.includes("look c3"), "one tree at a time, and nothing further ahead");
  finish("tree sha7");
  assert.ok(await until(() => log.includes("tree sha5")));
  assert.equal(states().c7, "ready");
  finish(...all(FIVE));
  assert.ok(await until(() => stops.done));
  const built = log.filter((l) => !l.endsWith("c9"));
  for (const kind of ["look", "tree"]) assert.deepEqual(built.filter((l) => l.startsWith(kind)), all(FIVE.slice(1)).filter((l) => l.startsWith(kind)), "in their order");
  assert.ok(said.length >= 5, "each is said as it is ready");
  assert.equal(new Set(said.map((s) => s.key)).size, said.length, "under a key of its own");
});

test("the newest that shows nothing yet still says it is being built, until every journey's pictures are in", async (t) => {
  const { stops, log, finish, states, rest, said } = build(await tempFolder(t, "stops-none", {}), { shows: "none" });
  t.after(() => stops.close());
  stops.due();
  finish("look c9");
  assert.ok(await until(() => stops.list().stops.length && !stops.building));
  await tick();
  assert.deepEqual([log.filter((l) => l === "look c9").length, states().c9], [1, "building"], "looked at, and the journey that can open its page may still come");
  const before = said.length;
  rest();
  assert.ok(await until(() => states().c9 === "ready"), "once it was looked at with all of them");
  assert.ok(said.length > before, "and the viewer is told");
});

test("the newest is looked at again once the browser has an address for a page of it, and not for another's", async (t) => {
  const changes = [change(9, { pages: ["/:locale/profile"] }), ...nine.slice(1)];
  const { stops, garden, log, finish } = build(await tempFolder(t, "stops-address", {}), { changes, shows: "none" });
  t.after(() => stops.close());
  const page = (path, url) => ({ type: "page", path, views: { guest: { type: "page", role: "guest", path, evidence: url ? [{ kind: "browser", url: `http://localhost:3000${url}` }] : [] } } });
  const looks = () => log.filter((l) => l === "look c9").length;
  const see = (...nodes) => { garden.graph = { ...garden.graph, nodes }; stops.due(); };
  finish("look c9");
  see(page("/:locale/profile"), page("/:locale/blank"));
  assert.ok(await until(() => looks() === 1 && !stops.building));
  see(page("/:locale/profile"), page("/:locale/blank", "/en/blank"));
  await tick();
  assert.equal(looks(), 1, "not a page of this change");
  see(page("/:locale/profile", "/en/profile"), page("/:locale/blank", "/en/blank"));
  assert.ok(await until(() => looks() === 2), "its page can be opened now");
});

test("the newest that shows nothing yet is still being built while it is looked at again, though every picture is in", async (t) => {
  const changes = [change(9, { pages: ["/:locale/profile"] })];
  const { stops, garden, log, finish, states, rest } = build(await tempFolder(t, "stops-again", {}), { changes, shows: "none" });
  t.after(() => stops.close());
  const looks = () => log.filter((l) => l === "look c9").length;
  stops.due();
  assert.ok(await until(() => looks() === 1));
  finish("look c9");
  rest();
  assert.ok(await until(() => states().c9 === "ready" && !stops.building));
  const visual = looks();
  garden.graph = { ...garden.graph, nodes: [{ type: "page", path: "/:locale/profile", views: { guest: { type: "page", role: "guest", path: "/:locale/profile", evidence: [{ kind: "browser", url: "http://localhost:3000/en/profile" }] } } }] };
  stops.due();
  assert.equal(states().c9, "building", "its page has an address now");
  assert.ok(await until(() => looks() === visual + 1 && states().c9 === "ready"), "and is ready once it was looked at");
});

test("one a person clicks goes next, before the one under way, which goes on after it", async (t) => {
  const { stops, log, finish, states, rest } = build(await tempFolder(t, "stops-click", {}));
  t.after(() => stops.close());
  finish("look c9");
  rest();
  assert.ok(await until(() => log.includes("look c7")));
  stops.want("sha3");
  assert.ok(await until(() => log.includes("tree sha3")), "while the second is still being built, its tree first");
  assert.ok(!log.includes("look c3"));
  assert.ok(!log.includes("look c5"));
  finish(...all(["c3"]));
  assert.ok(await until(() => states().c3 === "ready"));
  finish(...all(FIVE));
  assert.ok(await until(() => stops.done));
  // One that is ready, or a commit that is no stop, moves nothing
  const before = log.length;
  stops.want("sha3");
  stops.want("nothing");
  await tick();
  assert.equal(log.length, before);
});

test("a version that couldn't be built says why, and the next is built all the same", async (t) => {
  const { stops, finish, why, states, rest } = build(await tempFolder(t, "stops-failed", {}));
  t.after(() => stops.close());
  why.sha7 = "It didn’t start.";
  finish(...all(FIVE));
  rest();
  assert.ok(await until(() => stops.done));
  assert.deepEqual(states(), { c9: "ready", c7: "It didn’t start.", c5: "ready", c3: "ready", c1: "ready" });
  assert.deepEqual(stops.list().stops[1], { id: "c7", commit: "sha7", state: "ready", why: "It didn’t start." });
});

test("a pick that looks the same before and after gives its place to the neighbour whose code changed most of what is drawn, kept for the next start; a behaviour that differs keeps it", async (t) => {
  const drawn = async (list) => list.map(({ id }) => ({ c4: 2, c6: 9 })[id]);
  const early = build(await tempFolder(t, "stops-likeliest", {}), { visual: { drawn } });
  t.after(() => early.stops.close());
  early.alike.add("c5");
  early.finish(...all(FIVE), ...all(["c6"]));
  early.rest();
  assert.ok(await until(() => early.stops.done && early.stops.ids.includes("c6")));
  assert.ok(!early.log.some((l) => /c4|sha4/.test(l)), "the other isn't opened");
  // Alike in that: the older first
  const out = await tempFolder(t, "stops-alike", {}), first = build(out);
  first.alike.add("c5");
  first.finish(...all(FIVE), ...all(["c4"]));
  first.rest();
  assert.ok(await until(() => first.stops.done && first.stops.ids.includes("c4")));
  assert.deepEqual(first.stops.ids, ["c9", "c7", "c4", "c3", "c1"]);
  assert.ok(!first.log.includes("tree sha5"), "no tree is made for one that gives its place away");
  await first.stops.close();
  assert.deepEqual(JSON.parse(await readFile(join(out, STOPS_FILE), "utf8")), { version: 1, of: 9, base: FIVE, fixed: ["c9", "c7", "c4", "c3", "c1"], since: nine[0].at, alike: ["c5"], weights: { c4: 0, c6: 0 } });
  // Started again: the same five at once, and a tenth change that is in is added to them
  const again = build(out, { changes: [change(10), ...nine] });
  t.after(() => again.stops.close());
  again.stops.due();
  assert.ok(await until(() => again.stops.ids.length));
  assert.deepEqual(again.stops.ids, ["c10", "c9", "c7", "c4", "c3", "c1"]);
  const kept = build(await tempFolder(t, "stops-behaves", {}), { options: { behaves: (row) => row.id === "c5" } });
  t.after(() => kept.stops.close());
  kept.alike.add("c5");
  kept.finish(...all(FIVE));
  kept.rest();
  assert.ok(await until(() => kept.stops.done));
  assert.deepEqual(kept.stops.ids, FIVE);
});

test("a pick whose code shows only once somebody touches the page gives its place away unopened; with no neighbour left it is looked at after all", async (t) => {
  const quiet = new Set(["c5"]), still = async (entry) => quiet.has(entry.id);
  const one = build(await tempFolder(t, "stops-still", {}), { visual: { still } });
  t.after(() => one.stops.close());
  one.finish(...all(FIVE), ...all(["c4"]));
  one.rest();
  assert.ok(await until(() => one.stops.done && one.stops.ids.includes("c4")));
  assert.deepEqual(one.stops.ids, ["c9", "c7", "c4", "c3", "c1"]);
  assert.ok(!one.log.some((l) => l === "look c5" || l === "tree sha5"));
  for (const id of ["c4", "c6"]) quiet.add(id);
  const none = build(await tempFolder(t, "stops-still-all", {}), { visual: { still } });
  t.after(() => none.stops.close());
  none.finish(...all(FIVE));
  none.rest();
  assert.ok(await until(() => none.stops.done));
  assert.deepEqual(none.stops.ids, FIVE);
  assert.ok(none.log.includes("look c5") && none.log.includes("tree sha5"), "nothing is said of it from its code alone");
});

test("a pick given up before the whole history is read waits for it where no neighbour is known yet, and is not opened meanwhile", async (t) => {
  const start = async (name, whole) => {
    const one = build(await tempFolder(t, name, {}), { changes: nine.slice(0, 1), full: false, visual: { still: async (entry) => entry.id === "c9" } });
    t.after(() => one.stops.close());
    one.stops.due();
    assert.ok(await until(() => one.stops.ids.length && !one.stops.building));
    await tick();
    assert.deepEqual([one.log, one.states()], [[], { c9: "building" }]);
    one.garden.history = { changes: whole, full: true };
    one.garden.changes = { ...one.garden.changes, key: "k2" };
    one.stops.due();
    assert.ok(await until(() => one.log.length));
    return one.log;
  };
  assert.deepEqual(await start("stops-head-still", nine), ["look c8"]);
  assert.deepEqual(await start("stops-head-alone", nine.slice(0, 1)), ["look c9"], "nothing beside it after all");
});

test("two clicked one after the other: both are compared before either says it is ready, and the first doesn't push out the second", async (t) => {
  const { stops, comparisons, log, finish, states, rest } = build(await tempFolder(t, "stops-two-clicks", {}));
  t.after(() => stops.close());
  finish("look c9", "tree sha7", "tree sha3", "tree sha1", "look c5", "look c1");
  rest();
  assert.ok(await until(() => log.includes("look c7")));
  stops.want("sha5");
  assert.ok(await until(() => log.includes("tree sha5")));
  stops.want("sha3");
  assert.ok(await until(() => log.includes("look c3")));
  // The first one's tree ends while the second is compared
  finish("tree sha5");
  await tick();
  assert.equal(log.includes("look c5"), false, "it waits its turn");
  finish("look c3");
  assert.ok(await until(() => states().c3 === "ready"));
  assert.ok(comparisons.pages.c3);
  finish("look c7");
  assert.ok(await until(() => stops.done));
  assert.deepEqual(Object.keys(comparisons.pages).sort(), [...FIVE].sort(), "every one was looked at");
});

test("one that changed next to nothing is never opened where one close by changed far more: read once the history is whole, kept for the next start", async (t) => {
  const changes = Array.from({ length: 33 }, (_, i) => change(33 - i, { at: new Date(Date.UTC(2026, 0, 1) + (33 - i) * 36e5).toISOString() })), read = [];
  const drawn = async (list) => { read.push(list.length); return list.map(({ id }) => ({ c26: 300, c17: 40 })[id] ?? 1); };
  const out = await tempFolder(t, "stops-slight", {}), { stops, garden, log, finish, rest } = build(out, { changes, full: false, visual: { drawn } });
  t.after(() => stops.close());
  stops.due();
  assert.ok(await until(() => log.length));
  assert.deepEqual([stops.ids, read], [["c33"], []], "before that, the newest alone");
  Object.assign(garden, { history: { changes, full: true }, changes: { ...garden.changes, key: "k2" } });
  finish("look c33");
  rest();
  assert.ok(await until(() => log.includes("look c26")));
  assert.deepEqual([stops.ids, read], [["c33", "c26", "c17", "c9", "c1"], [15]], "in one go");
  assert.ok(!log.includes("look c25"));
  // On the disk by now, picks and all: written after what was read
  for (let kept = ""; !kept.includes('"base":["c33"'); await tick(5)) kept = await readFile(join(out, STOPS_FILE), "utf8").catch(() => "");
  let asked = 0;
  const again = build(out, { changes, visual: { drawn: async (list) => { asked++; return list.map(() => 0); } } });
  t.after(() => again.stops.close());
  again.stops.due();
  assert.ok(await until(() => again.stops.ids.length));
  assert.deepEqual([again.stops.ids, asked], [["c33", "c26", "c17", "c9", "c1"], 0]);
});

test("one compared and drawn is ready at once, whatever tree is being drawn; the old Latest has a tree to be made, and isn't ready before", async (t) => {
  const { stops, garden, log, finish, states, rest } = build(await tempFolder(t, "stops-own-tree", {}));
  t.after(() => stops.close());
  finish("look c9", "look c7", "tree sha3", "look c3");
  rest();
  assert.ok(await until(() => log.includes("tree sha7")));
  stops.want("sha3");
  assert.ok(await until(() => states().c3 === "ready"));
  assert.equal(states().c7, "building");
  const few = build(await tempFolder(t, "stops-few", {}), { changes: nine.slice(-3) });
  t.after(() => few.stops.close());
  few.finish(...all(["c1", "c2", "c3", "c4"]).filter((name) => name !== "tree sha3"));
  few.rest();
  assert.ok(await until(() => few.stops.done));
  few.garden.history = { changes: nine.slice(-4), full: true };
  few.garden.changes = { ...few.garden.changes, key: "k2" };
  few.stops.due();
  assert.ok(await until(() => few.log.includes("tree sha3")));
  assert.deepEqual(few.states(), { c4: "ready", c3: "building", c2: "ready", c1: "ready" });
  few.finish("tree sha3");
  assert.ok(await until(() => few.stops.done));
  assert.equal(few.log.filter((name) => name === "look c1").length, 1, "one that is made is not asked for again");
  assert.equal(garden.history.changes.length, 9);
});

test("one that couldn't be built is tried again when it is clicked; a build that fails with no reason says one", async (t) => {
  const { stops, garden, log, finish, why, states, rest } = build(await tempFolder(t, "stops-again", {}));
  t.after(() => stops.close());
  why.sha7 = "It took too long.";
  const { versionAhead } = garden;
  garden.versionAhead = (commit) => (commit === "sha5" ? Promise.reject(new Error("no")) : versionAhead(commit));
  finish(...all(FIVE));
  rest();
  assert.ok(await until(() => stops.done));
  assert.deepEqual([states().c7, states().c5], ["It took too long.", "This version couldn’t be built."]);
  delete why.sha7;
  stops.want("sha7");
  assert.ok(await until(() => states().c7 === "ready"));
  assert.equal(log.filter((name) => name === "tree sha7").length, 2);
});

test("a history that can't be read leaves nothing building for ever; what was prepared goes once all are made", async (t) => {
  const { stops, garden, log, finish, states } = build(await tempFolder(t, "stops-failed", {}), { changes: [change(9, { kind: "prompt" })], full: false, visual: { looked: async () => false } });
  t.after(() => stops.close());
  Object.assign(garden, { firstLeafed: true, leafed: true, lanesPending: false });
  stops.due();
  finish("look c9");
  assert.ok(await until(() => log.includes("look c9") && !stops.building));
  assert.equal(states().c9, "building", "the whole history may say more of it");
  assert.ok(!log.includes("tidy"));
  garden.changes = { ...garden.changes, key: "k2", failed: "The app’s history couldn’t be read." };
  stops.due();
  assert.ok(await until(() => states().c9 === "ready"));
  assert.ok(await until(() => log.includes("tidy")));
});

test("nothing is picked or built while what was made is being cleared", async (t) => {
  const { stops, log, finish, rest } = build(await tempFolder(t, "stops-clear", {}));
  t.after(() => stops.close());
  finish("look c9");
  rest();
  assert.ok(await until(() => log.includes("look c7")));
  const before = log.length;
  assert.equal(await stops.clear(async () => { finish("look c7"); stops.due(); await tick(); assert.deepEqual([log.length, stops.ids], [before, []]); return "cleared"; }), "cleared");
  finish(...all(FIVE));
  stops.due();
  assert.ok(await until(() => stops.done));
  assert.ok(log.length > before);
});

test("a tree is given the copy of the app its comparison left running", async (t) => {
  const given = [], serve = () => {}, one = build(await tempFolder(t, "stops-packages", {}), { visual: { serve } });
  t.after(() => one.stops.close());
  const { versionAhead } = one.garden;
  one.garden.versionAhead = (commit, how) => { given.push(how.serve); return versionAhead(commit); };
  one.finish("look c9", "look c7");
  one.rest();
  assert.ok(await until(() => one.log.includes("tree sha7")));
  assert.deepEqual(given, [serve]);
});

test("a new commit is added as the newest at once, from the short read: the five stay, it alone is compared, and the one that was the newest gets its tree", async (t) => {
  const { stops, garden, log, finish, rest } = build(await tempFolder(t, "stops-new", {}));
  t.after(() => stops.close());
  finish(...all(FIVE));
  rest();
  assert.ok(await until(() => stops.done));
  const before = log.filter((l) => l.startsWith("tree")).length;
  garden.history = { ...garden.history, fresh: [change(10), ...nine.slice(0, 4)] };
  garden.changes = { ...garden.changes, key: "k2" };
  finish("look c10");
  stops.due();
  assert.ok(await until(() => log.includes("look c10")));
  assert.ok(await until(() => stops.done));
  finish("tree sha9");
  assert.ok(await until(() => stops.done));
  assert.deepEqual(stops.ids, ["c10", ...FIVE]);
  assert.deepEqual(log.filter((l) => l.startsWith("tree")).slice(before), ["tree sha9"], "the one that was Live, and no other again");
  assert.deepEqual(log.filter((l) => l.startsWith("look")).slice(5), ["look c10"], "none of the five is compared again");
});

test("the five are fixed once all are ready: the history growing by far more than a quarter picks none again, one made since that looks the same is left out, and one of the five gone from the history isn't replaced", async (t) => {
  const out = await tempFolder(t, "stops-fixed", {}), first = build(out);
  first.finish(...all(FIVE));
  first.rest();
  assert.ok(await until(() => first.stops.done));
  await first.stops.close();
  assert.deepEqual(JSON.parse(await readFile(join(out, STOPS_FILE), "utf8")).fixed, FIVE);
  // Six more, where a quarter more used to pick the three between again
  const more = Array.from({ length: 6 }, (_, i) => change(15 - i)), grown = build(out, { changes: [...more, ...nine] });
  t.after(() => grown.stops.close());
  grown.alike.add("c12");
  grown.alike.add("c5");
  grown.finish(...all([...more.map((c) => c.id), ...FIVE]));
  grown.rest();
  assert.ok(await until(() => grown.stops.done && !grown.stops.ids.includes("c12")));
  assert.deepEqual(grown.stops.ids, ["c15", "c14", "c13", "c11", "c10", ...FIVE], "c5 keeps its place though it looks the same");
  await grown.stops.close();
  const lost = build(out, { changes: [...more, ...nine].filter((c) => c.id !== "c7") });
  t.after(() => lost.stops.close());
  lost.stops.due();
  assert.ok(await until(() => lost.stops.ids.length));
  assert.deepEqual(lost.stops.ids, ["c15", "c14", "c13", "c11", "c10", "c9", "c5", "c3", "c1"]);
});

test("before the whole history is read the newest alone is listed and compared, and the list says more is being read", async (t) => {
  const { stops, garden, log } = build(await tempFolder(t, "stops-head", {}), { full: false });
  t.after(() => stops.close());
  garden.changes.more = true;
  stops.due();
  assert.ok(await until(() => log.length));
  assert.deepEqual([stops.ids, stops.list().reading, log], [["c9"], true, ["look c9"]]);
  garden.history = { changes: nine, full: true };
  garden.changes = { ...garden.changes, key: "k2", more: false };
  stops.due();
  assert.deepEqual([stops.ids, stops.list().reading], [FIVE, false]);
});

test("the pictures that never end hold the others back only so long; a garden without pictures compares nothing ahead; one that builds no versions compares all five", async (t) => {
  const slow = build(await tempFolder(t, "stops-slow", {}), { options: { restMs: 60 } });
  t.after(() => slow.stops.close());
  slow.finish(...all(FIVE));
  slow.stops.due();
  assert.ok(await until(() => slow.stops.done), "the lanes are still pending");
  const none = build(await tempFolder(t, "stops-none", {}), { garden: { picturesOff: true, versionAhead: undefined } });
  t.after(() => none.stops.close());
  none.stops.due();
  assert.ok(await until(() => none.stops.done));
  assert.deepEqual([none.log, none.stops.ids], [[`warm ${FIVE.join()}`], FIVE]);
  const preview = build(await tempFolder(t, "stops-preview", {}), { garden: { versionAhead: undefined } });
  t.after(() => preview.stops.close());
  preview.finish(...all(FIVE));
  preview.rest();
  assert.ok(await until(() => preview.stops.done));
  assert.deepEqual(preview.log.filter((l) => l.startsWith("tree")), []);
  assert.deepEqual([...new Set(preview.log)], [...FIVE.map((id) => `look ${id}`), "tidy"]);
});

test("started again from nothing: what was picked is forgotten, and picked again with the next tree", async (t) => {
  const out = await tempFolder(t, "stops-clear", {}), { stops, garden, finish, rest } = build(out);
  t.after(() => stops.close());
  finish(...all(FIVE));
  rest();
  assert.ok(await until(() => stops.done));
  await stops.clear();
  const { graph } = garden;
  garden.graph = null;
  stops.due();
  assert.deepEqual([stops.ids, stops.list().list], [[], []]);
  await assert.rejects(readFile(join(out, STOPS_FILE)));
  garden.graph = graph;
  stops.due();
  assert.deepEqual(stops.ids, FIVE);
  assert.ok(await until(() => stops.done));
});

test("one whose comparison came late goes round again after those not tried yet, twice, and is still being built until then; given up on, it is ready with its tree", async (t) => {
  const { stops, comparisons, log, finish, rest, states } = build(await tempFolder(t, "stops-again", {}));
  t.after(() => stops.close());
  comparisons.prefetch = { c7: { state: "late", why: "It took too long." } };
  finish(...all(FIVE));
  rest();
  assert.ok(await until(() => stops.done));
  const looks = log.filter((l) => l.startsWith("look"));
  assert.deepEqual(looks, ["look c9", "look c7", "look c5", "look c3", "look c1", "look c7", "look c7"]);
  assert.equal(log.filter((l) => l === "tree sha7").length, 1, "its tree once, when it is given up on");
  assert.ok(log.indexOf("tree sha7") > log.lastIndexOf("look c7"));
  assert.deepEqual(states(), Object.fromEntries(FIVE.map((id) => [id, "ready"])));
});

const gapsIn = (stops) => (stops.list().gaps ?? []).map(({ older, newer, n }) => `${older}-${newer}: ${n}`);

test("once the five are fixed the list says what stands between them, and one asked for is listed at once, built after what is under way, and splits its gap", async (t) => {
  // c13 … c1: the five are c13, c10, c7, c4 and c1, two between each
  const thirteen = Array.from({ length: 13 }, (_, i) => change(13 - i)), five = ["c13", "c10", "c7", "c4", "c1"];
  const { stops, log, finish, states, rest } = build(await tempFolder(t, "stops-between", {}), { changes: thirteen });
  t.after(() => stops.close());
  stops.due();
  assert.ok(await until(() => log.length));
  assert.equal(stops.list().gaps, undefined, "none while the five are being made");
  assert.equal(stops.add("c6"), false, "and nothing to ask for");
  finish(...all(five));
  rest();
  assert.ok(await until(() => stops.done && stops.list().gaps));
  assert.deepEqual(gapsIn(stops), ["c10-c13: 2", "c7-c10: 2", "c4-c7: 2", "c1-c4: 2"]);
  assert.deepEqual(stops.between("c4", "c7").map((c) => [c.id, "recipe" in c]), [["c6", false], ["c5", false]]);
  assert.equal(stops.between("c1", "c7"), null);
  assert.equal(stops.add("nothing"), false);
  const before = log.length;
  for (const id of ["c5", "c12", "c6", "c5"]) assert.equal(stops.add(id), true);
  assert.deepEqual(stops.ids, ["c13", "c12", "c10", "c7", "c6", "c5", "c4", "c1"]);
  assert.deepEqual(gapsIn(stops), ["c10-c12: 1", "c7-c10: 2", "c1-c4: 2"], "a gap with nothing left in it is gone");
  assert.deepEqual(stops.list().gaps.map((gap) => gap.rows?.map((c) => [c.id, "recipe" in c])), [[["c11", false]], undefined, undefined], "one alone is there with no row to open");
  assert.deepEqual([states().c5, states().c12, states().c7], ["building", "building", "ready"]);
  await tick();
  assert.deepEqual(log.slice(before), ["look c5"], "another asked for doesn't push it out");
  finish(...all(["c5", "c12", "c6"]));
  assert.ok(await until(() => stops.done));
  assert.deepEqual(log.slice(before).filter((l) => l.startsWith("look")), ["look c5", "look c12", "look c6"], "in the order asked for, each once");
  assert.deepEqual(log.slice(before).filter((l) => l.startsWith("tree")), ["tree sha5", "tree sha12", "tree sha6"], "each with its tree");
});

test("several asked for at once are listed at once and built in the order given, or none of them where one stands in no gap", async (t) => {
  const thirteen = Array.from({ length: 13 }, (_, i) => change(13 - i));
  const { stops, log, finish, states, rest } = build(await tempFolder(t, "stops-all", {}), { changes: thirteen });
  t.after(() => stops.close());
  stops.due();
  finish(...all(["c13", "c10", "c7", "c4", "c1"]));
  rest();
  assert.ok(await until(() => stops.done && stops.list().gaps));
  const before = log.length;
  assert.deepEqual([stops.add(), stops.add("c6", "nothing"), stops.ids.length], [false, false, 5]);
  assert.equal(stops.add("c6", "c5", "c7"), true, "one that is listed already is no reason to refuse the others");
  assert.deepEqual(stops.ids, ["c13", "c10", "c7", "c6", "c5", "c4", "c1"]);
  assert.deepEqual(gapsIn(stops), ["c10-c13: 2", "c7-c10: 2", "c1-c4: 2"]);
  assert.deepEqual([states().c6, states().c5], ["building", "building"]);
  finish(...all(["c6", "c5"]));
  assert.ok(await until(() => stops.done));
  assert.deepEqual(log.slice(before).filter((l) => l.startsWith("look")), ["look c6", "look c5"]);
  assert.equal(stops.add("c6", "c5"), true);
  assert.equal(log.filter((l) => l === "look c6").length, 1);
});

test("one asked for stays though it looks the same, isn't looked at again with the next change, and is there at the next start", async (t) => {
  const out = await tempFolder(t, "stops-between-kept", {}), { stops, garden, log, finish, alike, rest } = build(out);
  finish(...all([...FIVE, "c4", "c10"]));
  rest();
  assert.ok(await until(() => stops.done && stops.list().gaps));
  alike.add("c4");
  assert.equal(stops.add("c4"), true);
  assert.ok(await until(() => stops.done));
  assert.deepEqual(stops.ids, ["c9", "c7", "c5", "c4", "c3", "c1"]);
  garden.history = { ...garden.history, fresh: [change(10)] };
  garden.changes = { ...garden.changes, key: "k2" };
  stops.due();
  assert.ok(await until(() => stops.done && stops.ids.length === 7));
  assert.equal(log.filter((l) => l === "look c4").length, 1);
  await stops.close();
  assert.deepEqual(JSON.parse(await readFile(join(out, STOPS_FILE), "utf8")).added, ["c4"]);
  const next = build(out);
  t.after(() => next.stops.close());
  next.stops.due();
  assert.ok(await until(() => next.stops.ids.length));
  assert.deepEqual(next.stops.ids, ["c9", "c7", "c5", "c4", "c3", "c1"]);
  assert.deepEqual(gapsIn(next.stops), ["c7-c9: 1", "c5-c7: 1", "c1-c3: 1"]);
  await next.stops.clear();
  next.stops.due();
  assert.ok(await until(() => next.stops.ids.length));
  assert.deepEqual([next.stops.ids, next.stops.list().gaps], [FIVE, undefined], "started from zero, nothing is added");
});

test("once nothing is being built, what the code of each change in a gap says of its logic is read, the newest first: each that has any stands in the list, and its gap is parted round it", async (t) => {
  const thirteen = Array.from({ length: 13 }, (_, i) => change(13 - i)), five = ["c13", "c10", "c7", "c4", "c1"];
  const line = (name, more = {}) => ({ kind: "limit", name, before: "1", after: "2", ...more }), who = (name) => line(name, { access: true });
  const says = { c12: [line("A"), line("B"), line("C"), line("D")], c6: [who("Layout sign-in")], c5: [who("User role checked")], c3: null, c2: [] }, read = [];
  let gate = null;
  const logicOf = async (entry) => { read.push(entry.id); await gate; if (entry.id === "c11") throw new Error("git"); return entry.id in says ? says[entry.id] : []; };
  const { stops, garden, finish, said, rest } = build(await tempFolder(t, "stops-logic", {}), { changes: thirteen, visual: { logicOf } });
  t.after(() => stops.close());
  stops.due();
  await tick();
  assert.deepEqual(read, [], "nothing while the five are being made");
  finish(...all(five));
  rest();
  assert.ok(await until(() => read.length === 12 && stops.list().logic?.length === 3));
  assert.deepEqual(read, ["c12", "c11", "c9", "c8", "c6", "c5", "c3", "c2", "c11", "c3", "c11", "c3"], "those that couldn't be read three times, and then no more");
  // Each stands in the list after the one before it, and what is left is folded beside it
  const { gaps, logic } = stops.list(), cards = () => (stops.list().logic ?? []).map((c) => `${c.after} < ${c.id}: ${c.lines.map((line) => line.name)}`);
  assert.deepEqual(gapsIn(stops), ["c10-c12: 1", "c7-c10: 2", "c1-c4: 2"], "one that couldn't be read claims nothing");
  assert.deepEqual(cards(), ["c10 < c12: A,B,C,D", "c5 < c6: Layout sign-in", "c4 < c5: User role checked"]);
  assert.ok(logic.every((c) => !("recipe" in c) && c.at));
  assert.deepEqual([said.at(-1).gaps, said.at(-1).logic], [gaps, logic], "the pages that are open are told");
  // They never come in one by one under the person's eyes: all of a gap, once it is read
  const firsts = said.map((list) => (list.logic ?? []).filter((c) => ["c5", "c6"].includes(c.id)).length);
  assert.deepEqual([...new Set(firsts)], [0, 2]);
  assert.deepEqual([stops.between("c10", "c12").map((c) => c.id), stops.between("c10", "c13")], [["c11"], null], "a gap is asked for by what it is between now");
  // One built leaves its gap, and its lines go with it: its comparison has yet to read them. None is read twice
  stops.add("c6");
  assert.deepEqual(stops.list().list.filter((c) => c.lines).map((c) => [c.id, c.lines.map((line) => line.name)]), [["c6", ["Layout sign-in"]]]);
  assert.deepEqual(cards(), ["c10 < c12: A,B,C,D", "c4 < c5: User role checked"]);
  finish(...all(["c6"]));
  assert.ok(await until(() => stops.done));
  await tick();
  assert.equal(read.length, 12);
  // One that holds something else now (a prompt that gained edits) is read again, and its old lines aren't said
  says.c5 = [];
  garden.history = { ...garden.history, changes: thirteen.map((c) => (c.id === "c5" ? { ...c, recipe: { commit: "sha5", more: 1 } } : c)) };
  garden.changes = { ...garden.changes, key: "k2" };
  let go;
  gate = new Promise((done) => { go = done; });
  stops.due();
  assert.ok(await until(() => read.length === 13));
  assert.deepEqual(cards(), ["c10 < c12: A,B,C,D"]);
  assert.deepEqual(stops.between("c4", "c6").map((c) => c.id), ["c5"]);
  // Started from zero as it is read: what comes in then is of nothing
  const cleared = stops.clear();
  await tick();
  go();
  await cleared;
  assert.deepEqual([stops.list().gaps, stops.list().logic, read.length], [undefined, undefined, 13]);
});

test("a garden that takes no pictures has the rules of its changes read too", async (t) => {
  const read = [], { stops, garden, finish } = build(await tempFolder(t, "stops-rules", {}), { visual: { readRules: async (entries) => { read.push(entries.map((c) => c.id)); } } });
  t.after(() => stops.close());
  garden.picturesOff = true;
  stops.due();
  assert.ok(await until(() => read.length));
  assert.deepEqual(read, [FIVE]);
  // And of one a person asked for
  Object.assign(garden, { firstLeafed: true, leafed: true });
  finish(...all([...FIVE, "c4"]));
  assert.ok(await until(() => stops.list().gaps));
  const n = read.length;
  assert.equal(stops.add("c4"), true);
  assert.deepEqual(read.slice(n), [["c9", "c7", "c5", "c4", "c3", "c1"]]);
});

test("the branch checked out is compared after the latest and before the others, again on each new commit, with no tree and none of the five", async (t) => {
  const own = (sha) => ({ id: "branch:feat", kind: "branch", at: change(9).at, label: "feat", of: "main", ahead: 3, pages: ["/"], byPage: {}, recipe: { commit: sha, parent: "sha4" } });
  const plans = [], { stops, garden, log, finish, rest } = build(await tempFolder(t, "stops-branch", {}), { visual: { plan: (ids) => plans.push(ids) } });
  t.after(() => stops.close());
  garden.history.branch = own("sha9");
  garden.changes.branch = { ...own("sha9"), recipe: undefined };
  finish("look c9", "tree sha9", "look branch:feat");
  rest();
  assert.ok(await until(() => log.includes("look c7")));
  assert.deepEqual(log.filter((l) => l.startsWith("look")).slice(0, 3), ["look c9", "look branch:feat", "look c7"]);
  assert.deepEqual(plans[0], [...FIVE, "branch:feat"]);
  const { branch, list, stops: listed } = stops.list();
  assert.deepEqual([branch.state, branch.row.label, branch.row.recipe], ["ready", "feat", undefined]);
  assert.ok(![...list, ...listed].some((c) => c.id === "branch:feat"), "in none of the list");
  finish(...all(FIVE));
  assert.ok(await until(() => stops.done && stops.list().gaps));
  assert.ok(!log.some((l) => l === "tree sha4"));
  const looks = () => log.filter((l) => l === "look branch:feat").length;
  assert.equal(looks(), 1);
  // A commit more: brought up to date in its place
  garden.history = { ...garden.history, fresh: [change(10)], branch: own("sha10") };
  garden.changes = { ...garden.changes, key: "k2" };
  stops.due();
  assert.equal(stops.list().branch.state, "building");
  finish(...all(["c10"]));
  assert.ok(await until(() => stops.list().branch.state === "ready" && stops.done));
  assert.equal(looks(), 2);
  // Back on main
  garden.history = { ...garden.history, branch: undefined };
  garden.changes = { ...garden.changes, key: "k3", branch: undefined };
  stops.due();
  assert.equal(stops.list().branch, undefined);
});

test("a commit made while the branch is compared ends that: the newest goes first, and the branch is ready only once its last commit was looked at", async (t) => {
  const own = (sha) => ({ id: "branch:feat", kind: "branch", at: change(9).at, label: "feat", of: "main", ahead: 3, pages: ["/"], byPage: {}, recipe: { commit: sha, parent: "sha4" } });
  const { stops, garden, log, finish, rest } = build(await tempFolder(t, "stops-branch-moves", {}));
  t.after(() => stops.close());
  garden.history.branch = own("sha9");
  finish("look c9", "look c10", "tree sha9");
  rest();
  assert.ok(await until(() => log.at(-1) === "look branch:feat"));
  garden.history = { ...garden.history, fresh: [change(10)], branch: own("sha10") };
  garden.changes = { ...garden.changes, key: "k2" };
  stops.due();
  assert.ok(await until(() => log.filter((l) => l === "look branch:feat").length === 2), "without the first one ending");
  const looks = log.filter((l) => l.startsWith("look"));
  assert.deepEqual(looks, ["look c9", "look branch:feat", "look c10", "look branch:feat"]);
  assert.equal(stops.list().branch.state, "building");
  finish("look branch:feat");
  assert.ok(await until(() => stops.list().branch.state === "ready"));
  // Another branch checked out as it is compared: nothing waits for the old one
  garden.history = { ...garden.history, branch: { ...own("sha4"), id: "branch:other" } };
  garden.changes = { ...garden.changes, key: "k3" };
  const last = () => log.filter((l) => l.startsWith("look")).at(-1);
  assert.ok(await until(() => /^look c/.test(last())), "the next of the five is under way: it ends first");
  stops.due();
  finish(last());
  assert.ok(await until(() => last() === "look branch:other"));
  garden.history = { ...garden.history, branch: undefined };
  garden.changes = { ...garden.changes, key: "k4" };
  stops.due();
  assert.ok(await until(() => /^look c/.test(last())), "the five go on");
  assert.equal(stops.list().branch, undefined);
});

test("with pictures off the branch has its rules read and nothing is compared, and it is found again after starting from nothing", async (t) => {
  const own = { id: "branch:feat", kind: "branch", at: change(9).at, label: "feat", of: "main", ahead: 3, pages: ["/"], byPage: {}, recipe: { commit: "sha9", parent: "sha4" } };
  const read = [], { stops, garden, log } = build(await tempFolder(t, "stops-branch-off", {}), { garden: { picturesOff: true, versionAhead: undefined }, visual: { readRules: async (entries) => { read.push(entries.map((c) => c.id)); } } });
  t.after(() => stops.close());
  garden.history.branch = own;
  stops.due();
  assert.ok(await until(() => stops.done && stops.list().branch.state === "ready"));
  assert.deepEqual(read[0], [...FIVE, "branch:feat"]);
  assert.deepEqual(log.filter((l) => l.startsWith("look")), []);
  await stops.clear();
  const n = read.length;
  assert.ok(await until(() => stops.list().branch?.state === "ready"));
  assert.ok(read.slice(n).some((ids) => ids.includes("branch:feat")), "read again, not kept from before");
  assert.ok(!stops.ids.includes("branch:feat"), "and never one of the five");
});
