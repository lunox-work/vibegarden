// Keeps a browser Vibegarden opens from saving data. Opening a page can
// save too (an analytics beacon, a visit counter), so every context that
// takes a picture sits behind this guard.
//
// settings.reads names requests that read through POST (GraphQL queries,
// session refresh): "POST /graphql", "/api/**". `*` stays within one path
// segment, `**` crosses them; no method means any method
import { LOCAL_HOSTS } from "./util.mjs";

export function readMatcher(reads = []) {
  const escape = (part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rules = reads.map((read) => {
    const [method, path] = read.includes(" ") ? read.split(" ") : [null, read];
    const source = path.split(/(\*\*|\*)/).map((part) => (part === "**" ? ".*" : part === "*" ? "[^/]*" : escape(part))).join("");
    return { method, re: new RegExp(`^${source}$`) };
  });
  return (method, path) => rules.some((r) => (!r.method || r.method === method) && r.re.test(path));
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const hostOf = (url) => url.hostname.toLowerCase();
// A request that could change data, to a local address or a host listed in
// settings.writeHosts (the app's hosted backend, such as Supabase), is
// dropped in the browser and noted: it never reaches the network, so not
// even a DNS lookup. Any local address, not only the app's: its API often
// listens on another port. A request that could change data to any other
// host still goes through, and its host is noted as one the guard doesn't
// cover. harmless(request): one whose writes are undone where it goes
// (a server function of a page being sketched)
export async function guardWrites(context, { reads = [], writeHosts = [], local = true } = {}, { blocked, quiet = new WeakSet(), uncovered = new Set(), harmless = null }) {
  const isRead = readMatcher(reads), listed = new Set(writeHosts.map((h) => h.toLowerCase()));
  const covered = (url) => (local && LOCAL_HOSTS.has(url.hostname)) || listed.has(hostOf(url));
  const saves = (request) => !SAFE_METHODS.has(request.method()) && !isRead(request.method(), new URL(request.url()).pathname);
  await context.route(covered, (route) => {
    const request = route.request();
    if (!saves(request) || harmless?.(request)) return route.fallback();
    const url = new URL(request.url()), host = hostOf(url);
    const entry = { method: request.method(), path: url.pathname, host: LOCAL_HOSTS.has(url.hostname) ? null : host };
    // The tab that asked, so a picture can say what its own page went without
    try { Object.defineProperty(entry, "page", { value: request.frame().page() }); } catch { /* a worker's */ }
    blocked.push(entry);
    quiet.add(request);
    return route.abort("blockedbyclient");
  });
  context.on("request", (request) => {
    let url;
    try { url = new URL(request.url()); } catch { return; }
    if (!/^https?:$/.test(url.protocol) || LOCAL_HOSTS.has(url.hostname) || listed.has(hostOf(url)) || !saves(request)) return;
    uncovered.add(hostOf(url));
  });
}

// A request that would renew a session: an OAuth refresh grant, in the
// address (Supabase) or the body (Auth0, Firebase)
export function isRenewal(method, url, body = "") {
  if (method !== "POST") return false;
  if (/[?&]grant_type=refresh_token\b/.test(url)) return true;
  return typeof body === "string" && (/(?:^|&)grant_type=refresh_token\b/.test(body) || /"grant_type"\s*:\s*"refresh_token"/.test(body));
}
// A sign-in copied from the person's own browser is theirs to renew: two
// clients renewing one session can end it for both. A context holding a
// copy drops every renewal, so the session is never rotated from under the
// person. dropped collects them; quiet marks them as the guard's own
export async function dropRenewals(context, { dropped = [], quiet = new WeakSet() } = {}) {
  await context.route(() => true, (route) => {
    const request = route.request();
    if (!isRenewal(request.method(), request.url(), request.postData() ?? "")) return route.fallback();
    dropped.push(new URL(request.url()).host);
    quiet.add(request);
    return route.abort("blockedbyclient");
  });
}
