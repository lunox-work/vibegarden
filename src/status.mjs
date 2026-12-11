// What a garden says in a few lines: its counts, its broken tests and its
// recorded changes. The CLI's summary counts with testCounts; the live
// hosts serve status() at /vibegarden/status.json for the bubble on the
// app's pages and the garden's Changes list. It carries only what the
// garden page already shows
import { readPairs, readRecording } from "./pairs.mjs";
import { roleLabel, shownTest } from "./tests/plain.mjs";

const PENDING = new Set(["missing", "not-run"]);
const testsOf = (graph) => (graph?.nodes ?? []).filter((n) => n.type === "test");

// Across every journey, as the footer counts them
export function testCounts(graph) {
  const tests = testsOf(graph);
  return {
    works: tests.filter((n) => n.status === "passed").length,
    broken: tests.filter((n) => n.status === "failed").length,
    pending: tests.filter((n) => PENDING.has(n.status)).length,
  };
}

const journeyOf = (graph, name) => graph?.roles?.find((r) => r.name === name)?.label ?? roleLabel({ name });
const sideOf = (side) => side && { status: side.status ?? null, complete: side.complete !== false, at: side.at ?? null };

export const STATUS_CHANGES = 20;

// graph: the garden's current graph, or null while it is still growing
export async function status({ graph = null, out = null, stage = null, limit = STATUS_CHANGES } = {}) {
  const byId = new Map((graph?.nodes ?? []).map((n) => [n.id, n]));
  const broken = testsOf(graph).filter((n) => n.status === "failed").map((n) => ({
    node: n.id, name: shownTest(graph, n), label: n.label, page: byId.get(n.page)?.path ?? n.path ?? null, journey: journeyOf(graph, n.role),
  }));
  const pairs = out ? (await readPairs(out)).slice(0, limit) : [];
  const changes = pairs.map((pair) => {
    const test = pair.frozen?.test ?? {};
    return {
      id: pair.id, name: pair.name, createdAt: pair.createdAt ?? null,
      test: { label: test.title ?? test.label ?? test.id ?? null, page: test.page ?? null, journey: journeyOf(graph, test.role ?? "guest") },
      before: sideOf(pair.before), after: sideOf(pair.after),
    };
  });
  const recording = out ? await readRecording(out) : null;
  return { counts: testCounts(graph), broken, changes, ...(recording ? { recording } : {}), ...(graph ? {} : { stage }) };
}
