// The app's own icon, for the placard beside the tree (src/viewer/placard.js):
// the favicon its code serves, read from the app's folder and carried on the
// graph as a data address, so a saved garden shows it too. Read from the
// code only, never fetched: what index.html (or SvelteKit's src/app.html)
// links, then the files Next.js and the usual public folders serve by name.
// Of what is linked, a drawing first, then the largest picture; a file over
// MAX_BYTES, or outside the app's folder, is passed over. None found, the
// placard carries the name alone.
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";

const MAX_BYTES = 40 * 1024;
const TYPES = { ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif" };
// What frameworks serve by name, in the order they win
const NAMED = [
  "app/icon.svg", "app/icon.png", "src/app/icon.svg", "src/app/icon.png", "app/favicon.ico", "src/app/favicon.ico",
  "public/favicon.svg", "public/favicon.png", "public/favicon.ico", "static/favicon.svg", "static/favicon.png", "static/favicon.ico",
  "public/icon.svg", "public/icon.png", "app/apple-icon.png", "src/app/apple-icon.png", "public/apple-touch-icon.png",
];
const PAGES = ["index.html", "src/app.html", "public/index.html"];

// The <link rel="icon"> hrefs of a page, best first
export function linkedIcons(html) {
  const out = [];
  for (const [tag] of String(html).matchAll(/<link\b[^>]*>/gi)) {
    const attr = (name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))?.slice(1).find((v) => v != null) ?? null;
    const rel = (attr("rel") ?? "").toLowerCase().split(/\s+/);
    const href = attr("href");
    if (!href || !(rel.includes("icon") || rel.includes("apple-touch-icon"))) continue;
    const ext = extname(href.split(/[?#]/)[0]).toLowerCase(), type = (attr("type") ?? "").toLowerCase();
    const size = Math.max(0, ...(attr("sizes") ?? "").split(/\s+/).map((s) => parseInt(s, 10) || 0));
    // A drawing scales; then the largest picture; an .ico last, whatever it holds
    const rank = ext === ".svg" || type.includes("svg") ? 1e6 : ext === ".ico" || type.includes("icon") ? 1 : size || (rel.includes("apple-touch-icon") ? 180 : 32);
    out.push({ href, rank, i: out.length });
  }
  return out.sort((a, b) => b.rank - a.rank || a.i - b.i).map((x) => x.href);
}

// The app's icon as a data address, or null
export async function readIcon(dir) {
  const root = resolve(dir);
  const inside = (p) => p === root || p.startsWith(root + sep);
  const tried = new Set();
  const take = async (rel) => {
    const file = resolve(root, rel);
    if (tried.has(file) || !inside(file)) return null;
    tried.add(file);
    const type = TYPES[extname(file).toLowerCase()];
    if (!type) return null;
    try {
      const info = await stat(file);
      if (!info.isFile() || info.size === 0 || info.size > MAX_BYTES) return null;
      return `data:${type};base64,${(await readFile(file)).toString("base64")}`;
    } catch { return null; }
  };
  for (const page of PAGES) {
    let html;
    try { html = await readFile(join(root, page), "utf8"); } catch { continue; }
    for (const raw of linkedIcons(html)) {
      // A data address in the page is already the icon, if small
      if (/^data:image\/[\w.+-]+[;,]/i.test(raw)) { if (raw.length <= MAX_BYTES * 1.4) return raw; continue; }
      if (/^[a-z][\w+.-]*:|^\/\//i.test(raw)) continue;
      let href = raw.split(/[?#]/)[0].replace(/%sveltekit\.assets%/g, "");
      try { href = decodeURI(href); } catch {}
      // An address from the site's root is served from its public folder
      const tries = href.startsWith("/")
        ? [`public${href}`, `static${href}`, href.slice(1)]
        : [join(dirname(page), href), `public/${href}`, `static/${href}`];
      for (const t of tries) { const got = await take(t); if (got) return got; }
    }
  }
  for (const rel of NAMED) { const got = await take(rel); if (got) return got; }
  return null;
}
