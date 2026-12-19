// Route paths in one spelling: "/a/:id", a catch-all as ":rest*"

// A folder or file name in bracket style (Next.js, SvelteKit, Nuxt, Astro):
// [id] and [[id]] are :id, [...rest] and [[...rest]] are :rest*. SvelteKit
// matchers ([id=integer]) keep only the name. A parameter may share its
// segment with fixed text: @[user] is @:user, [lang]-[slug] is :lang-:slug
export function bracketSegment(segment) {
  const all = /^\[{1,2}\.\.\.([^\]]+)\]{1,2}$/.exec(segment);
  if (all) return `:${all[1]}*`;
  return segment.replace(/\[{1,2}([^\][]+)\]{1,2}/g, (whole, name) => (name.startsWith("...") ? whole : `:${name.replace(/=.*$/, "")}`));
}

// What a segment of a route path holds: "rest" (:slug*, any number of
// segments), "all" (:id, one whole segment), "part" (@:user, a parameter
// with fixed text before or after it), or null for fixed text
const INSIDE = /:[A-Za-z_$][\w$]*/g;
export function paramIn(part) {
  if (/^:.+\*$/.test(part)) return "rest";
  const inside = part.match(INSIDE)?.length ?? 0;
  if (part.startsWith(":") && inside < 2) return "all";
  return inside ? "part" : null;
}
// The names of a segment's parameters, as written
export const paramNames = (part) => (paramIn(part) === "part" ? part.match(INSIDE).map((p) => p.slice(1)) : paramIn(part) ? [part.replace(/^:|\*$/g, "")] : []);
// A segment by its shape: parameters without their names, fixed text kept
export function segmentShape(part) {
  const kind = paramIn(part);
  return kind === "rest" ? ":*" : kind === "all" ? ":" : kind === "part" ? part.replace(INSIDE, ":") : part;
}
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A regex source for the text one segment matches
export function segmentPattern(part) {
  const kind = paramIn(part);
  if (kind === "rest") return ".+";
  if (kind === "all") return "[^/]+";
  if (kind !== "part") return escaped(part);
  let at = 0, out = "";
  for (const m of part.matchAll(INSIDE)) { out += `${escaped(part.slice(at, m.index))}[^/]+`; at = m.index + m[0].length; }
  return out + escaped(part.slice(at));
}
// Whether a path has a parameter anywhere in it
export const isPattern = (path) => path.split("/").some((part) => paramIn(part));

// (group) folders add nothing to the address
export const isGroup = (segment) => /^\(.*\)$/.test(segment);

export function joinPath(...parts) {
  const joined = parts.filter((p) => p != null && p !== "").join("/").replace(/\/{2,}/g, "/").replace(/\/$/, "");
  return joined.startsWith("/") ? joined || "/" : `/${joined}`;
}

// A route path from router code, or null when it is not a page address:
// catch-alls that answer "not found" ("*", "/:pathMatch(.*)*") and paths
// with regex parts
export function cleanRoutePath(path) {
  if (typeof path !== "string") return null;
  if (path === "*" || path === "/*" || /[()]/.test(path)) return null;
  const parts = path.split("/").map((p) => (p === "*" ? ":splat*" : p));
  return parts.join("/");
}

// A regex for matching concrete paths against a pattern route
export function routeMatcher(path) {
  return new RegExp(`^${path.split("/").map(segmentPattern).join("/")}$`);
}

// A path that names a file no person opens as a page: a script (a service
// worker's /sw.js), data (/manifest.webmanifest, /sitemap.xml, /robots.txt,
// /data.json), a picture, a font, a style or a download. Never a page to
// picture or to judge a sign-in by. A page's own extension (.html, .php),
// a dot inside a name (/v1.2/notes, /@jane.doe) and a name a parameter
// makes (TanStack's /files/{$name}.txt, a page of its own) are still pages
export const NOT_A_PAGE = /\.(?:[cm]?[jt]sx?|map|json|webmanifest|xml|rss|atom|txt|csv|tsv|ya?ml|md|ico|png|jpe?g|gif|webp|avif|svg|bmp|tiff?|css|s[ac]ss|less|woff2?|ttf|otf|eot|mp[34]|webm|og[gv]|wav|m4a|mov|pdf|zip|gz|tgz|wasm)$/i;
export function notAPage(path) {
  if (typeof path !== "string") return false;
  const last = path.split(/[?#]/)[0].replace(/\/+$/, "").split("/").pop();
  return !last.includes(":") && NOT_A_PAGE.test(last);
}
