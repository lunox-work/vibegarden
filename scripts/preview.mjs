// Renders the synthetic sample graph to out/preview/sample.html, for looking
// at viewer changes without running the CLI on a real app
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderHtml } from "../src/render.mjs";
import { recordedSampleGraph } from "../test/fixtures/sample-clip.mjs";
import { withBackendChanges } from "../test/fixtures/sample-graph.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(root, "out", "preview", "sample.html");
await mkdir(dirname(file), { recursive: true });
// A few pages carry a change to the code behind them, so the veins show
const graph = withBackendChanges(await recordedSampleGraph(dirname(file), { pace: 240, history: true, pictures: true }));
const baseline = { ...graph, nodes: graph.nodes.map(({ change, lastRun, ...node }) => node), changes: [] };
const variants = [
  [file, graph],
  [join(dirname(file), "baseline.html"), { ...baseline, run: { n: 1, full: true, commit: null, comparedWith: null } }],
  [join(dirname(file), "unchanged.html"), { ...baseline, run: { n: 3, full: true, commit: null, comparedWith: 2 } }],
  [join(dirname(file), "partial.html"), { ...baseline, run: { n: null, full: false, commit: null, comparedWith: null, reason: "Only the selected tests ran." } }],
];
await Promise.all(variants.map(([path, data]) => writeFile(path, renderHtml(data))));
console.log(`Preview: ${file}`);
