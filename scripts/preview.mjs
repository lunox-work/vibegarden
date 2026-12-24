// Renders the synthetic sample graph to out/preview/sample.html, for looking
// at viewer changes without running the CLI on a real app
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pickStops } from "../src/change-stops.mjs";
import { renderHtml } from "../src/render.mjs";
import { withBackendChanges, withChanges, withNursery } from "../test/fixtures/sample-graph.mjs";
import { picturedSampleGraph } from "../test/fixtures/sample-pictures.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(root, "out", "preview", "sample.html");
await mkdir(dirname(file), { recursive: true });
// A few pages carry a change to the code behind them, so the veins show
// Admin has no sign-in yet and Staff's ran out: each tree is taped. The
// app's history fills the list of changes down the left. Pages nothing
// links to, of several kinds, stand on the bed round the trunk
const graph = withNursery(withChanges(withBackendChanges(await picturedSampleGraph(dirname(file), { roles: ["member", "guest", "admin", "staff"], needs: { admin: "none", staff: "out" } }))));
await writeFile(file, renderHtml({ ...graph, stops: pickStops(graph.changes).ids }));
console.log(`Preview: ${file}`);
