// What a garden says in one small file: the live hosts serve status() at
// /vibegarden/status.json for the bubble on the app's pages. It carries
// only what the garden page already shows: how many pages it drew, or the
// stage it is at while it is still growing; and, for `vibegarden signin`,
// the journey whose sign-in the garden's own page can take (its name alone)
const pagesOf = (graph) => new Set((graph?.nodes ?? []).filter((n) => n.type === "page").map((n) => n.path)).size;

// graph: the garden's current graph, or null while it is still growing
export function status({ graph = null, stage = null, signin = null } = {}) {
  return { pages: pagesOf(graph), ...(graph ? {} : { stage }), ...(signin ? { signin } : {}) };
}
