// Keeps a browser Vibegarden opens from saving data. Opening a page can
// save too (an analytics beacon, a visit counter), so every context that
// takes a picture sits behind this guard.
//
// settings.reads names requests that read through POST (GraphQL queries,
// session refresh): "POST /graphql", "/api/**". `*` stays within one path
// segment, `**` crosses them; no method means any method. A GraphQL mutation
// is a save whatever its address is named (savesInGraphql)
import { savesInGraphql } from "./graphql-read.mjs";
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
// Whether a browser's request may save: isRead is readMatcher's. A form with
// a file in it has no body to read here, and an upload saves
export function maySave(request, isRead) {
  if (SAFE_METHODS.has(request.method())) return false;
  if (!isRead(request.method(), new URL(request.url()).pathname)) return true;
  const body = request.postData();
  return body === null ? /^multipart\//i.test(request.headers()["content-type"] ?? "") : savesInGraphql(body);
}
const hostOf = (url) => url.hostname.toLowerCase();

// ---- The app's own Supabase, guarded with no setting (F2)
// A hosted Supabase project's own address: <20 letters and digits>.supabase.co
export const HOSTED_SUPABASE = /^[a-z0-9]{20}\.supabase\.(?:co|in)$/i;
// The hosts of the Supabase the app names: in its .env files (any
// SUPABASE…URL), else in its code (https://<ref>.supabase.co). Never a
// local one, which is covered already, and never anything but the host
export function supabaseHostsIn({ env = {}, code = "" } = {}) {
  const urls = [...Object.entries(env).filter(([k]) => /SUPABASE\w*URL/i.test(k)).map(([, v]) => v), ...[...String(code).matchAll(/https:\/\/[a-z0-9]{20}\.supabase\.(?:co|in)\b/gi)].map((m) => m[0])];
  const hosts = urls.map((u) => { try { const url = new URL(String(u).trim()); return /^https?:$/.test(url.protocol) ? url.hostname.toLowerCase() : null; } catch { return null; } });
  return [...new Set(hosts.filter((h) => h && !LOCAL_HOSTS.has(h)))].sort();
}
// Read from the app (the scan's ctx and its source files): its .env files'
// lines, and the code of the files that mention Supabase. Only for an app
// whose packages name Supabase
const ENV_LINE = /^\s*(?:export\s+)?(\w*SUPABASE\w*URL\w*)\s*=\s*["']?([^"'\s#]+)/gim;
export async function readSupabaseHosts(ctx, sources = []) {
  if (!ctx?.read) return [];
  const pkg = await Promise.resolve(ctx.read("package.json")).then((t) => JSON.parse(t ?? "{}")).catch(() => ({}));
  if (!Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies }).some((d) => d.startsWith("@supabase/"))) return [];
  const env = {};
  for (const file of (ctx.files ?? []).filter((f) => /(?:^|\/)\.env(?:\.[\w.-]+)?$/.test(f) && !/example|sample|template/i.test(f))) for (const m of ((await ctx.read(file)) ?? "").matchAll(ENV_LINE)) env[m[1]] = m[2];
  let code = "";
  for (const file of sources.slice(0, 4000)) { const text = await ctx.read(file); if (text && /supabase\.(?:co|in)/i.test(text)) code += `${text}\n`; }
  return supabaseHostsIn({ env, code });
}
// The settings the browser is guarded by, with the app's own Supabase hosts
// (ownHosts) beside those writeHosts names
export const guardOf = (settings = {}) => ({ reads: settings.reads ?? [], writeHosts: settings.writeHosts ?? [], ownHosts: settings.ownHosts ?? [] });

// A request that could change data, to a local address or a host listed in
// settings.writeHosts (the app's hosted backend, such as Supabase), is
// dropped in the browser and noted: it never reaches the network, so not
// even a DNS lookup. Any local address, not only the app's: its API often
// listens on another port. The app's own Supabase is guarded so with no
// setting: a hosted project's address (HOSTED_SUPABASE), and the hosts its
// code or .env files name (ownHosts, readSupabaseHosts); there a renewal
// goes through as before, since a browser holding a copy of the person's
// sign-in drops it already (dropRenewals, asked first) and one the person
// made in the window is the garden's own to renew. A request that could
// change data to any other host still goes through, and its host is noted
// as one the guard doesn't cover. harmless(request): one whose writes are
// undone where it goes (a server function of a page being sketched)
export async function guardWrites(context, { reads = [], writeHosts = [], ownHosts = [], local = true } = {}, { blocked, quiet = new WeakSet(), uncovered = new Set(), harmless = null }) {
  const isRead = readMatcher(reads), listed = new Set(writeHosts.map((h) => h.toLowerCase())), own = new Set(ownHosts.map((h) => h.toLowerCase()));
  const ownSupabase = (url) => !listed.has(hostOf(url)) && (own.has(hostOf(url)) || HOSTED_SUPABASE.test(url.hostname));
  const covered = (url) => (local && LOCAL_HOSTS.has(url.hostname)) || listed.has(hostOf(url)) || ownSupabase(url);
  const saves = (request) => maySave(request, isRead);
  await context.route(covered, (route) => {
    const request = route.request();
    if (!saves(request) || harmless?.(request)) return route.fallback();
    const url = new URL(request.url()), host = hostOf(url);
    if (ownSupabase(url) && isRenewal(request.method(), request.url(), request.postData() ?? "")) return route.fallback();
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
    if (!/^https?:$/.test(url.protocol) || LOCAL_HOSTS.has(url.hostname) || listed.has(hostOf(url)) || ownSupabase(url) || !saves(request)) return;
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
