// What a garden says in one small file: the live hosts serve status() at
// /vibegarden/status.json for the bubble on the app's pages. It carries
// only what the garden page already shows: how many pages it drew, or the
// stage it is at while it is still growing; for `vibegarden signin`, the
// journey whose sign-in the garden's own page can take (its name alone);
// and, while a sign-in is wanted, take: where the bubble hands this
// browser's sign-in over, with the same token the garden's page holds
// (src/host/take.mjs); and seen: where the bubble says which page the
// person opened (src/host/seen.mjs). A page on another site can't read
// this file: it is sent with no CORS header, and only to a Host of this
// machine
import { pageNodes } from "./pages.mjs";

const pagesOf = (graph) => new Set(pageNodes(graph).map((n) => n.path)).size;

// graph: the garden's current graph, or null while it is still growing
export function status({ graph = null, stage = null, signin = null, take = null, seen = null } = {}) {
  return { pages: pagesOf(graph), ...(graph ? {} : { stage }), ...(signin ? { signin } : {}), ...(take ? { take } : {}), ...(seen ? { seen } : {}) };
}
