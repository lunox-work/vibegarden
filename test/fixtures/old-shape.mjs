// A graph in the shape it had before 18 December 2026 (version 1): a node
// for each page in each journey, its id with the journey in it. The
// viewer's tests are written in it: the viewer reads it as one node per
// page (linkViews in src/pages.mjs), as it reads an older saved garden
import { everyView, nodeOf, viewId } from "../../src/pages.mjs";

export function oldShape(graph) {
  if (!graph) return { nodes: [], edges: [] };
  const views = everyView(graph);
  const nodes = views.map((v) => {
    const page = nodeOf(v), own = { ...v };
    delete own.evidence;
    const reach = v.reach ? { ...v.reach, ...(v.reach.from ? { from: viewId(v.reach.from, v.role) } : {}) } : v.reach;
    return { id: viewId(page.id, v.role), role: v.role, type: "page", path: page.path, label: page.label, ...own, ...(v.reach !== undefined ? { reach } : {}),
      evidence: [...(page.evidence ?? []), ...(Object.hasOwn(v, "evidence") ? v.evidence : [])], ...(page.lastChange ? { lastChange: page.lastChange } : {}), ...(page.behind ? { behind: page.behind } : {}) };
  });
  const edges = (graph.edges ?? []).map((e) => (e.role ? { ...e, from: viewId(e.from, e.role), to: viewId(e.to, e.role) } : e));
  const { nodes: _, edges: __, ...rest } = graph;
  return { ...rest, version: 1, nodes, edges };
}
