// Where an app's pages are: under the base its own config or router names,
// and after a "#" where it routes by the hash. Routes stay as the app names
// them (/login): only the address a browser opens has the base before it
// (pageHref), and an address a browser ended at is read back to its route
// (appPath). A base is kept as one string:
//   ""          none: /login is at /login
//   "/app/"     Vite's base: /app/login, and Home at /app/ (Vite answers
//               /app, without its slash, with its own 404)
//   "/docs"     Next's basePath, Astro's base, or a router's basename:
//               /docs/login, Home at /docs
//   "/app/#"    a hash router: /app/#/login, Home at /app/#/
// Read only where it is written out (a string, never a setting's value):
// Vite's `base`, Astro's `base`, Next's `basePath`, React Router's `basename`, Vue Router's
// createWebHistory("/app/"), and a hash router (HashRouter,
// createHashRouter, createWebHashHistory, createHashHistory).
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (F8)

const VITE_CONFIG = /^vite\.config\.[cm]?[jt]s$/;
const NEXT_CONFIG = /^next\.config\.[cm]?[jt]s$/;
const ASTRO_CONFIG = /^astro\.config\.[cm]?[jt]s$/;
// Comments out of the way, so a base left in one isn't read
const uncommented = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
// A key's value where it is a string written out that starts with "/"
const literalOf = (text, key) => new RegExp(`(?:^|[\\s,{(])${key}\\s*:\\s*(["'\`])(/[^"'\`$\\s]*)\\1`, "m").exec(text)?.[2] ?? null;
const BASENAME = /\bbasename\s*(?:=\s*\{?\s*|:\s*)(["'`])(\/[^"'`$\s]*)\1/;
const WEB_HISTORY = /\bcreateWebHistory\(\s*(["'`])(\/[^"'`$\s]*)\1/;
const HASH_ROUTER = /<HashRouter\b|\bcreateHashRouter\(|\bcreateWebHashHistory\(|\bcreateHashHistory\(/;
// A hash router of the app's own, which reads the route out of the hash with
// Home where there is none: location.hash.slice(1) || "/". Taken only where
// nothing else says how the app is routed, since a page may keep something
// else there
const OWN_HASH = /\blocation\.hash\s*\.\s*(?:slice|substring|substr)\(\s*1\s*\)\s*(?:\|\||\?\?)\s*(["'`])\/\1/;
const OTHER_ROUTER = /\bfrom\s*["'](?:react-router(?:-dom)?|@tanstack\/[\w-]*router|vue-router|wouter|@remix-run\/[\w-]+|@reach\/router|next\/[\w-]+|preact-router|@solidjs\/router|svelte-routing)["'/]/;
const clean = (path) => (path ? path.replace(/\/{2,}/g, "/") : null);
const bare = (path) => (path ?? "").replace(/\/+$/, "");

// The base, from the app's files. ctx: the scan's (read(file), files);
// sources: its own source files, where a router is
export async function readAppBase(ctx, sources = []) {
  const top = (pattern) => ctx.files.filter((f) => pattern.test(f)).sort();
  let vite = null, next = null, astro = null, router = null, hash = false, own = false, other = false;
  for (const file of top(VITE_CONFIG)) { const text = await ctx.read(file); vite ??= text ? literalOf(uncommented(text), "base") : null; }
  for (const file of top(NEXT_CONFIG)) { const text = await ctx.read(file); next ??= text ? literalOf(uncommented(text), "basePath") : null; }
  for (const file of top(ASTRO_CONFIG)) { const text = await ctx.read(file); astro ??= text ? literalOf(uncommented(text), "base") : null; }
  for (const file of sources) {
    const raw = await ctx.read(file);
    if (raw) other ||= OTHER_ROUTER.test(raw);
    if (!raw || !/basename|createWebHistory|Hash(?:Router|History)|location\.hash/.test(raw)) continue;
    const text = uncommented(raw);
    router ??= BASENAME.exec(text)?.[2] ?? WEB_HISTORY.exec(text)?.[2] ?? null;
    hash ||= HASH_ROUTER.test(text);
    own ||= OWN_HASH.test(text);
  }
  const framework = top(NEXT_CONFIG).length || top(ASTRO_CONFIG).length;
  return baseOf({ vite: clean(vite), next: clean(next ?? astro), router: clean(router), hash: hash || (own && !other && !framework && !router) });
}

// The one string, from what each place says
export function baseOf({ vite = null, next = null, router = null, hash = false } = {}) {
  // Vite serves the app at its base with its slash: /app/
  const served = bare(vite) ? `${bare(vite)}/` : null;
  if (hash) return `${served ?? "/"}#`;
  // A router's basename the same as Vite's base is Vite's, with its slash
  const front = bare(router) && (!served || bare(router) !== bare(served)) ? bare(router) : served ?? (bare(next) || null);
  return front ?? "";
}

// The address a browser opens for path (a route's, with its query if any)
// at app (the app's origin, or any address of it)
export function pageHref(path, app, base = "") {
  if (/^[a-z][\w+.-]*:/i.test(path)) return path;
  if (!base) return new URL(path, app).href;
  const origin = new URL(app).origin, at = path.startsWith("/") ? path : `/${path}`;
  if (base.endsWith("#")) return `${origin}${base}${at}`;
  return `${origin}${at === "/" ? base : `${bare(base)}${at}`}`;
}

// Goes to href, and where the app has nothing there, to the same address with
// a slash at its end: Astro's trailingSlash "always" answers /about with a
// 404 and serves /about/ alone. go(href) opens an address and gives its
// response; the last one asked for is given back. A name with a dot in it is
// a file's, and Home and a hash router's page have nothing to add
export async function goSlashed(href, go) {
  const response = await go(href), url = new URL(href);
  if (response?.status() !== 404 || url.hash.startsWith("#/") || url.pathname.endsWith("/") || /\.[^/]*$/.test(url.pathname)) return response;
  url.pathname += "/";
  return go(url.href);
}

// The route an address stands for: its path under the base, with no
// trailing slash; under a hash router, the path in its hash. An address
// outside the base is its own path. null where it isn't an address
export function appPath(url, base = "") {
  let u;
  try { u = new URL(url); } catch { return null; }
  const trim = (p) => p.replace(/\/+$/, "") || "/";
  if (!base) return trim(u.pathname);
  const hash = base.endsWith("#"), front = bare(hash ? base.slice(0, -1) : base);
  const p = u.pathname, under = !front || p === front || p.startsWith(`${front}/`);
  if (!under) return trim(p);
  if (hash) { const h = u.hash.replace(/^#/, "").split("?")[0]; return h.startsWith("/") ? trim(h) : "/"; }
  return trim(p.slice(front.length));
}

// What a page's own script does in the page to be at an address: the part
// of it after the origin (history.pushState takes it), the hash kept
export function inPage(href) {
  try { const u = new URL(href); return u.pathname + u.search + u.hash; } catch { return href; }
}
