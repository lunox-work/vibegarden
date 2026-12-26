// Addresses for pattern pages (/events/:id) found in the app's own code,
// for a page no link and no browsing gave one: a quoted path that fits the
// pattern (<Link to="/events/42">, navigate("/blog/hello")), and content
// files in the route's folder (content/blog/hello.md for /blog/:slug).
// They are guesses: the garden tries a few, keeps the picture of one that
// opens the page, and lets one that doesn't go without a trace
// (docs/specs/2026-12-14-pictures-and-bubble-design.md). Local files only.
import { routeResolver } from "./graph.mjs";
import { isSource } from "./source-files.mjs";
import { isLocale, LOCALE_PARAM, localesInCode } from "./locale.mjs";

export const MAX_GUESSES = 3;
const COMPONENT = /\.(?:svelte|vue|astro)$/;
// A quoted path with no template part, no parameter and no file extension
const QUOTED = /["'`](\/[A-Za-z0-9\-._~%/]*[A-Za-z0-9\-_~%])["'`]/g;
const CONTENT = /\.(?:md|mdx|markdoc|json|ya?ml)$/;

// scan: scanRepository's result. Route path → up to MAX_GUESSES paths,
// those spelled in the code first
export async function addressesInCode(scan) {
  const found = new Map();
  const routes = scan?.routes ?? [], ctx = scan?.ctx;
  const patterns = routes.filter((r) => r.path.includes(":"));
  if (!ctx || !patterns.length) return found;
  const resolve = routeResolver(routes);
  const add = (route, path) => {
    const list = found.get(route) ?? [];
    if (list.length >= MAX_GUESSES || list.includes(path)) return;
    list.push(path);
    found.set(route, list);
  };
  // /buttons is no address of /:locale: "buttons" is no language
  let listed = null;
  const inLanguage = async (route, path) => { const [first] = route.split("/").filter(Boolean); return !LOCALE_PARAM.test(first ?? "") || isLocale(path.split("/")[1], listed ??= await localesInCode(scan)); };
  try {
    for (const file of ctx.files) {
      if (!isSource(file) && !COMPONENT.test(file)) continue;
      const text = await ctx.read(file);
      if (!text) continue;
      for (const [, quoted] of text.matchAll(QUOTED)) {
        const path = quoted.replace(/\/+$/, "") || "/";
        if (/\.[a-z0-9]{2,5}$/i.test(path) || path.startsWith("//")) continue;
        const route = resolve(path);
        if (route !== path && route.includes(":") && await inLanguage(route, path)) add(route, path);
      }
    }
    // A language in front (/:locale/dashboard, app/[locale]/…): the first
    // the code lists, else English. The rest of the address has no other
    // part to fill
    const local = patterns.filter((r) => { const [first, ...rest] = r.path.split("/").filter(Boolean); return LOCALE_PARAM.test(first ?? "") && !rest.some((part) => part.startsWith(":") || part.startsWith("*")); });
    if (local.length) {
      const lang = (listed ??= await localesInCode(scan))[0] ?? "en";
      for (const route of local) add(route.path, `/${lang}${route.path.replace(/^\/[^/]+/, "")}`);
    }
    // Content files: /blog/:slug from content/blog/<slug>.md, also under
    // src/, and a blog's posts/ or _posts/
    for (const route of patterns) {
      const m = /^\/((?:[^/:]+\/)*[^/:]+)\/:[A-Za-z0-9_]+$/.exec(route.path);
      if (!m) continue;
      const folder = m[1];
      const folders = [`content/${folder}/`, `src/content/${folder}/`, ...(/(?:^|\/)(?:blog|posts?)$/.test(folder) ? ["posts/", "_posts/", "src/posts/"] : [])];
      for (const file of ctx.files) {
        const dir = folders.find((d) => file.startsWith(d));
        if (!dir || !CONTENT.test(file)) continue;
        const name = file.slice(dir.length).replace(CONTENT, "");
        if (!name || name.includes("/") || name === "index" || name.startsWith("_")) continue;
        add(route.path, `/${folder}/${name}`);
      }
    }
  } catch { return new Map(); }
  return found;
}
