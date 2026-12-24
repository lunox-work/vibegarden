import assert from "node:assert/strict";
import { test } from "node:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { archiveBlob } from "../src/archive.mjs";
import { logicExamples, logicProblem, matchesLogic } from "../src/logic-config.mjs";
import { createLogicHistory } from "../src/logic-history.mjs";
import { logicKey } from "../src/logic-store.mjs";
import { createWorkLog } from "../src/work-log.mjs";
import { createHost } from "../src/host/core.mjs";
import { tempFolder } from "./fixtures/folder.mjs";
import { logicFixture, delivery, quote } from "./fixtures/logic.mjs";

const supportsPermissions = process.allowedNodeEnvironmentFlags.has("--allow-net");
const skip = supportsPermissions ? false : "Historical execution needs Node 25 or later";
const entryFor = (commit) => ({ id: `commit:${commit}`, kind: "commit", recipe: { commit }, files: [{ path: "api/quote.mjs" }] });
function history(t, { repo, out, log }, changes, scenario = delivery) {
  const host = createLogicHistory({ repo, out, log, history: () => ({ changes }), context: () => ({ app: null, scenarios: [scenario] }) });
  t.after(() => host.close());
  const ask = (entry, fields = {}, header = host.token, onPart) => host.respond({ header, onPart, search: new URLSearchParams({ change: entry.id, scenario: scenario.id, ...fields }) });
  return Object.assign(ask, { host });
}

test("logic settings validate relative paths, distinct scenarios and deterministic variants", () => {
  assert.equal(logicProblem([delivery]), null);
  assert.match(logicProblem([delivery, delivery]), /distinct/);
  assert.match(logicProblem([{ ...delivery, module: "../outside.mjs" }]), /app-relative/);
  assert.match(logicProblem([{ ...delivery, path: "//outside.test" }]), /local request path/);
  assert.match(logicProblem([{ ...delivery, watch: ["../secret"] }]), /app-relative/);
  assert.match(logicProblem([{ ...delivery, clock: "2026-01-01" }]), /UTC timestamp/);
  assert.match(logicProblem([{ ...delivery, cases: [{ ...delivery.cases[0], body: {} }] }]), /write method/);
  assert.deepEqual(logicExamples(delivery).map((item) => item.query.total), [10, 30, 40]);
  assert.equal(matchesLogic({ files: [{ path: "apps/web/api/quote.mjs" }] }, delivery, "apps/web"), true);
  assert.equal(matchesLogic({ files: [{ path: "apps/other/api/quote.mjs" }] }, delivery, "apps/web"), false);
});

test("a matching change reports the Node requirement on older hosts", { skip: supportsPermissions }, async (t) => {
  const fixture = await logicFixture(t);
  const entry = entryFor(await fixture.commit("Raise the minimum", { "api/quote.mjs": quote(35) }));
  const ask = history(t, fixture, [entry]);
  const { body } = await ask(entry);
  assert.equal(body.state, "unavailable");
  assert.match(body.after.reason, /Node.js 25/);
});

test("the distinguishing example replays identically, has an exact Git transition and keeps an outcome across opens", { skip }, async (t) => {
  const fixture = await logicFixture(t);
  const changed = entryFor(await fixture.commit("Raise the free delivery minimum", { "api/quote.mjs": quote(35) }));
  const control = await fixture.commit("Restyle checkout", { "app/page.tsx": "export default function Home() { return <main className='green'>Checkout</main>; }\n" });
  const controlEntry = { ...entryFor(control), files: [{ path: "app/page.tsx" }] };
  const scenario = { ...delivery, watch: ["app/page.tsx"], observe: [...delivery.observe, { title: "Clock", pointer: "/clock" }, { title: "Random", pointer: "/nonce" }, { title: "Details", pointer: "/details" }] };
  const ask = history(t, fixture, [changed, controlEntry], scenario);
  assert.equal((await ask(changed, {}, "wrong")).status, 403);
  assert.equal((await ask({ id: "unlisted" })).status, 404);
  const first = await ask(changed);
  assert.equal(first.status, 200);
  const { body } = first;
  assert.equal(body.state, "changed");
  assert.match(body.example.title, /total 30/);
  assert.deepEqual(body.counts, { changed: 1, same: 2, unavailable: 0 });
  assert.deepEqual([body.before.values[0].value, body.after.values[0].value], [0, 5]);
  assert.equal(body.before.values[1].value, "2026-02-02T12:00:00.000Z");
  assert.deepEqual(body.before.values.slice(1), body.after.values.slice(1));
  assert.equal(JSON.stringify(await ask(changed)), JSON.stringify(first));
  assert.equal(JSON.stringify(await ask(changed, { action: "replay" })), JSON.stringify(first));
  assert.equal((await ask(controlEntry)).body.state, "same");
  const range = (await ask(changed, { action: "timeline", case: body.example.id })).body;
  assert.deepEqual(range.rows.map((row) => [row.rev, row.transition]), [[fixture.start, null], [changed.recipe.commit, true]]);
  assert.deepEqual(await ask(changed, { action: "keep", case: body.example.id, side: "before" }), { status: 200, body: { expected: body.before, matches: false } });
  const reopen = history(t, fixture, [changed], scenario);
  const saved = (await reopen(changed)).body;
  assert.deepEqual(saved.expected, body.before);
  assert.equal(saved.matches, false);
  assert.deepEqual(await readdir(join(fixture.out, "behavior", "worktrees")), []);
});

test("unavailable revisions stay in the range and a prompt overlay runs its own code", { skip }, async (t) => {
  const fixture = await logicFixture(t);
  const gap = await fixture.commit("Introduce missing dependency", { "api/quote.mjs": 'import "./unavailable.mjs";\n' });
  const restored = entryFor(await fixture.commit("Restore checkout", { "api/quote.mjs": quote(35) }));
  const { hash } = await archiveBlob(join(fixture.out, "changes"), quote(25));
  const prompt = { ...restored, id: "prompt:discount", kind: "prompt", recipe: { base: restored.recipe.commit, files: { "api/quote.mjs": hash } } };
  const ask = history(t, fixture, [restored, prompt]);
  const result = (await ask(restored)).body;
  assert.equal(result.state, "unavailable");
  assert.match(result.before.reason, /imports/);
  const proof = (await ask(prompt)).body;
  assert.equal(proof.state, "changed");
  assert.deepEqual([proof.before.values[0].value, proof.after.values[0].value], [5, 0]);
  const timeline = (await ask(prompt, { action: "timeline", case: proof.example.id })).body;
  assert.equal(timeline.endsAtBase, true);
  assert.deepEqual(timeline.rows.map((row) => [row.rev, row.outcome.state, row.transition]), [
    [fixture.start, "ready", null], [gap, "unavailable", null], [restored.recipe.commit, "ready", null],
  ]);
  assert.deepEqual(timeline.rows.at(-1).range, { from: fixture.start, to: restored.recipe.commit });
});

test("runs reject network access and withhold outcomes that vary between fresh processes", { skip }, async (t) => {
  const fixture = await logicFixture(t);
  const outgoing = entryFor(await fixture.commit("Call another service", {
    "api/quote.mjs": 'export async function GET() { await fetch("http://127.0.0.1:43291"); return Response.json({fee: 1}); }\n',
  }));
  const variable = entryFor(await fixture.commit("Report the process id", {
    "api/quote.mjs": "export function GET() { return Response.json({fee: process.pid}); }\n",
  }));
  const ask = history(t, fixture, [outgoing, variable], { ...delivery, vary: undefined });
  assert.match((await ask(outgoing)).body.after.reason, /outside the isolated run/);
  const { body } = await ask(variable);
  assert.equal(body.state, "unavailable");
  assert.match(body.after.reason, /different outcomes/);
  assert.equal((await ask(variable, { action: "keep", case: "cart", side: "after" })).body.reason, body.after.reason);
});

test("a write compares its in-memory effect and redirect target with the same request body", { skip }, async (t) => {
  const fixture = await logicFixture(t);
  const save = (destination, name) => `export async function POST(request, { fixture }) {
    fixture.orders.push({ label: (await request.json()).label + ${JSON.stringify(name)} });
    return Response.redirect("http://localhost" + ${JSON.stringify(destination)}, 303);
  }\n`;
  await fixture.commit("Save the order", { "api/quote.mjs": save("/cart", "") });
  const entry = entryFor(await fixture.commit("Clarify the confirmation", { "api/quote.mjs": save("/thanks", " received") }));
  const scenario = { ...delivery, method: "POST", vary: undefined,
    observe: [{ title: "Saved label", pointer: "/orders/0/label", source: "fixture" }, { title: "Next page", pointer: "/location", source: "headers" }],
    cases: [{ id: "save", title: "Save an order", body: { label: "Order" }, fixture: { orders: [] } }],
  };
  assert.equal(logicProblem([scenario]), null);
  const { body } = await history(t, fixture, [entry], scenario)(entry);
  assert.equal(body.state, "changed");
  assert.equal(body.before.status, 303);
  assert.equal(body.after.status, 303);
  assert.deepEqual(body.before.values.map((v) => v.value), ["Order", "http://localhost/cart"]);
  assert.deepEqual(body.after.values.map((v) => v.value), ["Order received", "http://localhost/thanks"]);
});

test("a comparison and a history say what they know as they go, and nothing said is taken back", { skip }, async (t) => {
  const fixture = await logicFixture(t);
  await fixture.commit("Keep the minimum", { "notes.txt": "1" });
  const entry = entryFor(await fixture.commit("Raise the minimum", { "api/quote.mjs": quote(35) }));
  const ask = history(t, fixture, [entry]), parts = [];
  const { body } = await ask(entry, {}, undefined, (part) => parts.push(structuredClone(part)));
  assert.deepEqual(parts.map((p) => [p.done, p.total]), [[1, 3], [2, 3]]);
  for (const part of parts) {
    for (const [i, { state }] of part.examples.entries()) assert.ok(state === null || state === body.examples[i].state);
    if (part.example) assert.deepEqual([part.example, part.before, part.after, part.state], [body.example, body.before, body.after, body.state]);
  }
  const rows = [];
  const range = (await ask(entry, { action: "timeline", case: body.example.id }, undefined, (part) => rows.push(structuredClone(part.rows)))).body;
  assert.ok(rows.length >= 2, "the rows first, then each as it is checked");
  assert.deepEqual(rows[0].map((row) => row.outcome), [null, null, null]);
  for (const part of rows) for (const [i, row] of part.entries()) {
    if (row.outcome) assert.deepEqual(row.outcome, range.rows[i].outcome);
    if (row.transition !== null) assert.equal(row.transition, range.rows[i].transition);
    assert.ok(!row.range);
  }
  assert.deepEqual(range.rows.map((row) => row.transition), [null, false, true]);
});

test("the Dev panel hears of each comparison, its versions and examples, and only counts what was kept", { skip }, async (t) => {
  const fixture = await logicFixture(t), log = createWorkLog();
  const broken = { ...entryFor(await fixture.commit("Break it", { "api/quote.mjs": "export const nothing = 1;\n" })), label: "Break it" };
  const raised = { ...entryFor(await fixture.commit("Raise the minimum", { "api/quote.mjs": quote(35) })), label: "Raise the minimum" };
  await history(t, { ...fixture, log }, [broken]).host.index();
  let { rows: [row], status, counts } = log.view();
  assert.equal(status, "All 1 comparisons are done.");
  assert.deepEqual([row.label, row.detail, row.state], ["Delivery fee", "Break it · 3 unavailable", "warn"]);
  const [before, after] = row.rows;
  assert.match(before.label, /^before · [0-9a-f]{8}$/);
  assert.equal(before.detail, "3 run");
  assert.equal(after.rows[0].detail, "This version doesn't export a handler for that request.");
  assert.ok(after.rows[0].phases.some((p) => p.name === "running it twice"));
  assert.deepEqual(counts, { "examples run": 3, "examples with no answer": 3, "comparisons made": 1 });
  // A later garden finds every answer kept
  const good = { ...raised, recipe: { commit: await fixture.commit("Lower it", { "api/quote.mjs": quote(20) }) } };
  await history(t, fixture, [good]).host.index();
  log.clear();
  const ask = history(t, { ...fixture, log }, [good]);
  await ask.host.index();
  assert.deepEqual([log.view().rows, log.view().counts], [[], { "kept from before": 1 }]);
  await ask(good);
  assert.match(log.view().rows[0].label, /^opened · Delivery fee$/);
});

test("examples run in the background are there when opened, and give way to one asked for", { skip }, async (t) => {
  const fixture = await logicFixture(t);
  const entries = [entryFor(await fixture.commit("Raise the minimum", { "api/quote.mjs": quote(35) })), entryFor(await fixture.commit("Lower it", { "api/quote.mjs": quote(20) }))].reverse();
  const ask = history(t, fixture, entries), indexing = ask.host.index();
  const [a, b] = await Promise.all([ask(entries[1]), ask(entries[1])]);
  assert.equal(a.body.state, "changed");
  assert.deepEqual(a, b);
  await indexing;
  // What the list goes by: each example's key in the history, and how it came out
  const outcome = (entry) => ask.host.outcomes.states[logicKey([entry.recipe, delivery])];
  assert.deepEqual([ask.host.outcomes.going, outcome(entries[0]), outcome(entries[1])], [false, "changed", "changed"]);
  const kept = async () => (await readdir(join(fixture.out, "behavior", "runs"))).length;
  // Three revisions, three examples each
  assert.equal(await kept(), 9);
  const parts = [];
  assert.equal((await ask(entries[0], {}, undefined, (part) => parts.push(part))).body.state, "changed");
  assert.equal(await kept(), 9);
  // Closed part way, it leaves nothing behind
  const other = history(t, { ...fixture, out: `${fixture.out}-2` }, entries), under = other.host.index();
  other.host.close();
  await under;
  assert.deepEqual(await readdir(join(`${fixture.out}-2`, "behavior", "worktrees")).catch(() => []), []);
});

test("the examples of the changes shown are looked at then, not at the next word from the garden, and an open page adds none", { skip }, async (t) => {
  const change = (i) => ({ id: `c${i}`, kind: "commit", at: new Date(Date.UTC(2026, 0, i)).toISOString(), pages: ["/"], byPage: { "/": { files: [] } }, recipe: { commit: `sha${i}` } });
  const changes = Array.from({ length: 9 }, (_, i) => change(9 - i)), heard = new Set();
  let runs = 0;
  const garden = {
    graph: { roles: [{ name: "guest" }], nodes: [] }, stage: null, failure: null, state: { settings: {}, scan: null }, start: () => Promise.resolve(), close() {}, changed: async () => {}, subscribe(fn) { heard.add(fn); return () => heard.delete(fn); },
    firstLeafed: true, leafed: true, lanesPending: false, changes: { key: "k", list: [], more: false, reading: false, failed: null, commits: [] }, history: { changes }, historySoFar: () => ({ changes, full: true }), changesList: () => changes,
    historyDone: async () => { runs++; return { changes }; }, versionAhead: async () => null, treeAt: async () => null, pageHistories: { page: async () => ({ changes: [{ id: "c2" }] }), entry: () => null },
  };
  const looked = new Set(), visual = { token: "x", state: null, comparisons: { going: false, pages: {}, why: {}, words: {}, rules: {} }, plan() {}, prefetch({ ids }) { looked.add(ids[0]); return Promise.resolve(); }, looked: async () => true, alike: (entry) => entry.id === "c5", close: async () => {}, compare() {}, signedIn: async () => {} };
  const host = createHost({ repo: await tempFolder(t, "logic-due", { "package.json": {} }), out: await tempFolder(t, "logic-due-out", {}), garden, visualHistory: () => visual });
  t.after(() => host.close());
  const settled = async () => { for (let was = -1; was !== runs;) { was = runs; await new Promise((done) => setTimeout(done, 80)); } return runs; };
  await settled();
  for (const fn of [...heard]) fn({ seq: 1, stage: null, graph: garden.graph, picturing: null });
  const first = await settled();
  assert.ok(looked.has("c4") && first >= 2, "the five, and again for the one that took c5's place");
  await host.handleWeb(new Request("http://localhost:5173/vibegarden/history?path=/"), { address: "127.0.0.1" });
  assert.equal(await settled(), first, "an open page lists the changes shown alone");
});
