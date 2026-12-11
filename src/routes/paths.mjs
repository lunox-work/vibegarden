// Route paths in one spelling: "/a/:id", a catch-all as ":rest*"

// A folder or file name in bracket style (Next.js, SvelteKit, Nuxt, Astro):
// [id] and [[id]] are :id, [...rest] and [[...rest]] are :rest*. SvelteKit
// matchers ([id=integer]) keep only the name
export function bracketSegment(segment) {
  const all = /^\[{1,2}\.\.\.([^\]]+)\]{1,2}$/.exec(segment);
  if (all) return `:${all[1]}*`;
  const one = /^\[{1,2}([^\]]+)\]{1,2}$/.exec(segment);
  return one ? `:${one[1].replace(/=.*$/, "")}` : segment;
}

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
  const body = path.split("/").map((part) => {
    if (/^:.+\*$/.test(part)) return ".+";
    if (part.startsWith(":")) return "[^/]+";
    return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }).join("/");
  return new RegExp(`^${body}$`);
}
