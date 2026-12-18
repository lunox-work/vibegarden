// The pages of the graph, and what each journey found on them. Everything
// that reads a page for a journey comes through here, so the graph's shape
// is known in one place.
// Spec: docs/specs/2026-12-18-one-node-per-page-design.md
//
// The viewer inlines this file (see src/render.mjs), so it imports nothing
// and touches no Node API.

// Every page node of the graph
export const pageNodes = (graph) => (graph?.nodes ?? []).filter((n) => n.type === "page");
// Every page of every journey, as that journey sees it
export const everyView = (graph) => pageNodes(graph);
// The pages of one journey, as it sees them
export const pagesOf = (graph, role) => pageNodes(graph).filter((n) => n.role === role);
// One journey's page at a path, or null
export const pageIn = (graph, role, path) => pageNodes(graph).find((n) => n.role === role && n.path === path) ?? null;
// The page with an id, as its journey sees it: { page, role }, or null
export function pageById(graph, id) {
  const page = pageNodes(graph).find((n) => n.id === id);
  return page ? { page, role: page.role ?? null } : null;
}
// Ties each journey's view of a page back to its page, after the graph was
// read from JSON or copied
export const linkViews = (graph) => graph;
