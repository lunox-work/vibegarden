// The app's own icon, for the tag on the trunk (src/viewer/app-tag.js):
// the favicon its code serves, read from the app's folder and carried on the
// graph, so a saved garden shows it too. Read from the code only, never
// fetched: what index.html (or SvelteKit's src/app.html) links, or a
// TanStack app's root route, then what Next.js serves by name or its root
// layout's metadata names, then the files the usual public folders serve by
// name. Of what is linked in a page, a drawing first, then the largest
// picture. A small one travels inside the graph as a data address; one over
// INLINE_BYTES is copied beside the pages' pictures, so no snapshot carries
// it, and is taken only when no small one stands beside it. One over
// MAX_BYTES, or outside the app's folder, is passed over. None found, the tag
// shows a tree.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat, unlink } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";
import { nextMetadata, readPages, rootRouteHead, tagsOf, uncommented } from "./app-head.mjs";
import { writeWhole } from "./util.mjs";

const INLINE_BYTES = 40 * 1024, MAX_BYTES = 2 * 1024 * 1024;
const TYPES = { ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif" };
// What frameworks serve by name, in the order they win. In Next.js an icon
// file wins over the metadata; the favicon.ico its starter came with doesn't
const NEXT_ICONS = ["app/icon.svg", "app/icon.png", "src/app/icon.svg", "src/app/icon.png"];
const NEXT_FAVICONS = ["app/favicon.ico", "src/app/favicon.ico"];
const NAMED = [
  "public/favicon.svg", "public/favicon.png", "public/favicon.ico", "static/favicon.svg", "static/favicon.png", "static/favicon.ico",
  "public/icon.svg", "public/icon.png", "app/apple-icon.png", "src/app/apple-icon.png", "public/apple-touch-icon.png",
];
// A copied icon's file: its name is its content's, so it never changes
const COPIED = /^icon-[0-9a-f]{12}\.\w+$/;

// The hrefs of [{ href, type, sizes, apple }], best first
function ranked(links) {
  return links.map(({ href, type, sizes, apple }, i) => {
    const ext = extname(href.split(/[?#]/)[0]).toLowerCase(), kind = String(type ?? "").toLowerCase();
    const size = Math.max(0, ...String(sizes ?? "").split(/\s+/).map((s) => parseInt(s, 10) || 0));
    // A drawing scales; then the largest picture; an .ico last, whatever it holds
    const rank = ext === ".svg" || kind.includes("svg") ? 1e6 : ext === ".ico" || kind.includes("icon") ? 1 : size || (apple ? 180 : 32);
    return { href, rank, i };
  }).sort((a, b) => b.rank - a.rank || a.i - b.i).map((x) => x.href);
}
// The <link rel="icon"> hrefs of a page, best first
export function linkedIcons(html) {
  const links = [];
  for (const attr of tagsOf(uncommented(html), "link")) {
    const rel = (attr("rel") ?? "").toLowerCase().split(/\s+/), href = attr("href"), apple = rel.includes("apple-touch-icon");
    if (href && (rel.includes("icon") || apple)) links.push({ href, type: attr("type"), sizes: attr("sizes"), apple });
  }
  return ranked(links);
}
// Those of a Next.js app's metadata: icons is an address, a list, or lists
// by kind, each entry an address or { url, type, sizes }
function metadataIcons(icons) {
  const links = [];
  const add = (value, apple = false) => {
    for (const v of [value].flat()) {
      const href = typeof v === "string" ? v : v?.url;
      if (typeof href === "string" && href) links.push({ href, type: v.type, sizes: v.sizes, apple });
    }
  };
  if (typeof icons === "string" || Array.isArray(icons)) add(icons);
  else if (icons) { add(icons.icon); add(icons.shortcut); add(icons.apple, true); }
  return ranked(links);
}

// The app's icon: a data address, or with an output folder, for a bigger
// one, its copy there (shots/icon-….png). null for none
export async function readIcon(dir, { out = null } = {}) {
  const icon = await findIcon(resolve(dir), out);
  // A copy the app no longer uses goes
  if (out) {
    const shots = join(out, "shots");
    for (const f of await readdir(shots).catch(() => [])) if (COPIED.test(f) && `shots/${f}` !== icon) await unlink(join(shots, f)).catch(() => {});
  }
  return icon;
}

async function findIcon(root, out) {
  const take = async (rel, big) => {
    const file = resolve(root, rel), ext = extname(file).toLowerCase(), type = TYPES[ext];
    if (!type || !file.startsWith(root + sep)) return null;
    try {
      const info = await stat(file);
      if (!info.isFile() || info.size === 0 || info.size > (big ? MAX_BYTES : INLINE_BYTES)) return null;
      const bytes = await readFile(file);
      return bytes.length <= INLINE_BYTES ? `data:${type};base64,${bytes.toString("base64")}` : await copy(bytes, ext, out);
    } catch { return null; }
  };
  // The first that can be taken: a small one, else a big one
  const firstOf = async (files) => {
    for (const big of out ? [false, true] : [false]) for (const file of files) {
      const got = file.startsWith("data:") ? file : await take(file, big);
      if (got) return got;
    }
    return null;
  };
  // Where the file behind an address may be; the web is never asked
  const filesOf = (hrefs, page = "") => hrefs.flatMap((raw) => {
    // A data address in the page is already the icon, if small
    if (/^data:image\/[\w.+-]+[;,]/i.test(raw)) return raw.length <= INLINE_BYTES * 1.4 ? [raw] : [];
    if (/^[a-z][\w+.-]*:|^\/\//i.test(raw)) return [];
    let href = raw.split(/[?#]/)[0].replace(/%sveltekit\.assets%/g, "");
    try { href = decodeURI(href); } catch {}
    // An address from the site's root is served from its public folder
    return href.startsWith("/")
      ? [`public${href}`, `static${href}`, href.slice(1)]
      : [join(dirname(page), href), `public/${href}`, `static/${href}`];
  });
  for (const { page, html } of await readPages(root)) {
    const got = await firstOf(filesOf(linkedIcons(html), page));
    if (got) return got;
  }
  // A TanStack app's root route links them as a page would
  const routed = ((await rootRouteHead(root))?.links ?? []).filter((l) => typeof l.href === "string" && /(?:^|\s)icon(?:\s|$)/i.test(l.rel ?? "")).map((l) => l.href);
  return await firstOf(filesOf(routed))
    ?? await firstOf(NEXT_ICONS)
    ?? await firstOf(filesOf(metadataIcons((await nextMetadata(root))?.icons)))
    ?? await firstOf(NEXT_FAVICONS)
    ?? await firstOf(NAMED);
}

// A big icon, copied beside the pages' pictures under its content's name
async function copy(bytes, ext, out) {
  const name = `icon-${createHash("sha256").update(bytes).digest("hex").slice(0, 12)}${ext}`, file = join(out, "shots", name);
  if (!(await stat(file).then((s) => s.size === bytes.length, () => false))) {
    await mkdir(dirname(file), { recursive: true });
    await writeWhole(file, bytes);
  }
  return `shots/${name}`;
}
