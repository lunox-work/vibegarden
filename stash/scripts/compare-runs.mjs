// Do two runs draw the same garden? Compares two flow.json files on what
// should repeat: journeys and page ids, edges with their action and status,
// the parent the viewer draws each page under, and which screen sizes each
// page has. Leaves out what may differ: times, file paths, crawl hashes.
//   node scripts/compare-runs.mjs <a/flow.json> <b/flow.json>
// Exit 1 on a difference. Development only, not in the package
import { readFile } from "node:fs/promises";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";

const [a, b] = process.argv.slice(2);
if (!a || !b) { console.error("usage: node scripts/compare-runs.mjs <a/flow.json> <b/flow.json>"); process.exit(2); }
const graphs = await Promise.all([a, b].map(async (path) => JSON.parse(await readFile(path, "utf8"))));

const sizes = (n) => {
  const e = n.evidence?.find((x) => x.profiles);
  return e ? Object.entries(e.outcomes ?? {}).map(([name, o]) => `${name}:${o.status}`).join(",") : "";
};
function shape(g) {
  return {
    roles: g.roles.map((r) => `${r.name}:${r.status}`).sort(),
    pages: g.nodes.filter((n) => n.type === "page").map((n) => `${n.id} ${n.path} ${n.status}`).sort(),
    tests: g.nodes.filter((n) => n.type === "test").map((n) => `${n.id} ${n.status}`).sort(),
    edges: g.edges.map((e) => `${e.role} ${e.from} → ${e.to ?? e.targetPath} · ${e.action} · ${e.status}`).sort(),
    sizes: g.nodes.filter((n) => n.type === "page" && sizes(n)).map((n) => `${n.id} ${sizes(n)}`).sort(),
  };
}

// The viewer picks one display parent per page; read it from each journey
async function parents(browser, graph) {
  const page = await browser.newPage();
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await page.waitForFunction(() => window.vibegardenTest?.model);
  const out = [];
  for (const role of graph.roles.filter((r) => r.status === "observed").map((r) => r.name)) {
    out.push(...await page.evaluate((name) => {
      window.vibegardenTest.setRole(name);
      return [...window.vibegardenTest.model.info.values()].map((n) => `${name} ${n.page.id} under ${n.parent?.id ?? "(root)"}`);
    }, role));
  }
  await page.close();
  return out.sort();
}

const [sa, sb] = graphs.map(shape);
const browser = await launchBrowser();
try { [sa.parents, sb.parents] = await Promise.all(graphs.map((g) => parents(browser, g))); }
finally { await browser.close(); }

let differ = false;
for (const key of Object.keys(sa)) {
  const only = (x, y) => x.filter((v) => !y.includes(v));
  const [left, right] = [only(sa[key], sb[key]), only(sb[key], sa[key])];
  console.log(`${key}: ${sa[key].length} vs ${sb[key].length}${left.length || right.length ? " · DIFFER" : " · same"}`);
  for (const v of left) console.log(`  only in a: ${v}`);
  for (const v of right) console.log(`  only in b: ${v}`);
  differ ||= !!(left.length || right.length);
}
process.exit(differ ? 1 : 0);
