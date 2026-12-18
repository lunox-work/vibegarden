// The pages of the graph, and what each journey found on them. Everything
// that reads a page for a journey comes through here, so the graph's shape
// is known in one place.
// Spec: docs/specs/2026-12-18-one-node-per-page-design.md
//
// A page is one node: its id, path, name, where the code has it and its
// last change, once. What each journey found there is its view, under
// node.views[journey]: status, reason, its picture (evidence), reach,
// broken, sketch, heading, and not, when the page is someone else's. A view
// reads the page's own fields through it (its prototype is the page), so a
// journey's page reads as one object: view.path, view.label, view.status.
// view.role names its journey and view.pageNode is the node; neither is
// written out.
//
// The viewer inlines this file (see src/render.mjs), so it imports nothing
// and touches no Node API.

// What the page holds once for every journey
const SHARED_KEYS = new Set(["id", "type", "path", "label", "lastChange", "behind"]);
// The graph's nodes the views were last tied to, and how many
const LINKED = Symbol("linked");

// A graph from before 18 December 2026 (version 1): a node for each page in
// each journey, ids route:<journey>:<hash>. Made into one node per page,
// in place: ids lose their journey, links and reach follow
function upgrade(graph) {
  const byPath = new Map(graph.nodes.filter((n) => n.type === "page" && n.views).map((n) => [n.path, n])), ids = new Map(), out = [];
  for (const n of graph.nodes) {
    if (n.type !== "page" || typeof n.role !== "string") { out.push(n); continue; }
    let page = byPath.get(n.path);
    if (!page) {
      // Its id without the journey in it: route:guest:<hash> is route:<hash>
      const parts = typeof n.id === "string" ? n.id.split(":") : [];
      const id = parts.length > 2 && parts[1] === n.role ? [parts[0], ...parts.slice(2)].join(":") : n.id;
      page = { id, type: "page", path: n.path, label: n.label, evidence: (n.evidence ?? []).filter((e) => e.kind !== "browser"), views: {} };
      if (n.lastChange) page.lastChange = n.lastChange;
      if (n.behind) page.behind = n.behind;
      byPath.set(n.path, page);
      out.push(page);
    }
    ids.set(n.id, page.id);
    const view = {};
    for (const [k, v] of Object.entries(n)) if (!SHARED_KEYS.has(k) && k !== "role" && k !== "evidence") view[k] = v;
    const seen = (n.evidence ?? []).filter((e) => e.kind === "browser");
    if (seen.length) view.evidence = seen;
    page.views[n.role] = view;
  }
  for (const page of byPath.values()) for (const v of Object.values(page.views)) if (v.reach?.from) v.reach = { ...v.reach, from: ids.get(v.reach.from) ?? v.reach.from };
  graph.edges = (graph.edges ?? []).map((e) => ({ ...e, from: ids.get(e.from) ?? e.from, to: ids.get(e.to) ?? e.to }));
  graph.nodes = out;
  graph.version = 2;
}

// A view's journey and page, kept off the JSON
const tie = (view, page, role) => Object.defineProperties(view, { role: { value: role, enumerable: false, configurable: true }, pageNode: { value: page, enumerable: false, configurable: true } });

// Ties each journey's view of a page back to its page: after the graph was
// read from JSON or copied, or made by hand. An older graph is made one
// node per page first. Returns the graph
export function linkViews(graph) {
  const nodes = graph?.nodes;
  if (!Array.isArray(nodes)) return graph;
  const was = graph[LINKED];
  if (was && was.nodes === nodes && was.length === nodes.length) return graph;
  if (nodes.some((n) => n.type === "page" && !n.views && typeof n.role === "string")) upgrade(graph);
  for (const page of graph.nodes) {
    if (page.type !== "page") continue;
    page.views ??= {};
    for (const [role, view] of Object.entries(page.views)) {
      if (Object.getPrototypeOf(view) === page && view.pageNode === page && view.role === role) continue;
      Object.setPrototypeOf(view, page);
      tie(view, page, role);
    }
  }
  Object.defineProperty(graph, LINKED, { value: { nodes: graph.nodes, length: graph.nodes.length }, enumerable: false, configurable: true });
  return graph;
}
// A journey's view of a page, made for it: status and reason to start
export function addView(page, role, fields = {}) {
  const view = Object.setPrototypeOf({ status: "source-only", reason: null, ...fields }, page);
  tie(view, page, role);
  (page.views ??= {})[role] = view;
  return view;
}

// Whether a journey has the page as its own: not when it is someone
// else's (view.not)
const own = (view) => !!view && !view.not;

// Every page node of the graph, one for each page
export const pageNodes = (graph) => (linkViews(graph)?.nodes ?? []).filter((n) => n.type === "page");
// Every journey's own pages, as each sees them, journey by journey
export function everyView(graph) {
  const nodes = pageNodes(graph), names = [...new Set([...(graph?.roles ?? []).map((r) => r.name), ...nodes.flatMap((n) => Object.keys(n.views))])];
  return names.flatMap((role) => nodes.map((n) => n.views[role]).filter(own));
}
// The pages of one journey, as it sees them
export const pagesOf = (graph, role) => pageNodes(graph).map((n) => n.views[role]).filter(own);
// One journey's page at a path, or null
export function pageIn(graph, role, path) {
  const view = pageNodes(graph).find((n) => n.path === path)?.views[role];
  return own(view) ? view : null;
}
// A page's id with a journey in it, route:<journey>:<hash>: the page as
// that journey sees it, for an address. A graph before version 2 had these
// for its nodes' own ids
export const viewId = (id, role) => (role ? String(id).replace(/^([^:]+):/, `$1:${role}:`) : id);
// The page with an id: { page, role }, page the journey's view when the
// id names a journey (viewId, or an older graph's id), else the node and
// role null. Or null
export function pageById(graph, id) {
  if (typeof id !== "string") return null;
  const nodes = pageNodes(graph), node = nodes.find((n) => n.id === id);
  if (node) return { page: node, role: null };
  const named = /^([^:]+):([^:]+):(.+)$/.exec(id);
  const found = named && nodes.find((n) => n.id === `${named[1]}:${named[3]}`);
  if (!found) return null;
  const view = found.views[named[2]];
  return own(view) ? { page: view, role: named[2] } : { page: found, role: null };
}
// The page node a journey's view is of (the node itself for a node)
export const nodeOf = (page) => page?.pageNode ?? page;
// A journey's view of a page with some fields changed: a spread ({ ...view })
// would drop what it has from its page (path, label) and whose it is
export const copyOf = (view, fields = {}) => (view?.pageNode ? tie(Object.assign(Object.create(Object.getPrototypeOf(view)), view, fields), view.pageNode, view.role) : { ...view, ...fields });
