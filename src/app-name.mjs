// The app's own name, for the tag on the trunk and the browser tab's
// title: what its code calls it, read in a fixed order, so the same code
// always gives the same name. The order:
//
//   1. the names a page gives its app: application-name, then
//      apple-mobile-web-app-title, then og:site_name (in Next.js, the same
//      three in the root layout's metadata; in TanStack Start, in the root
//      route's head)
//   2. its web manifest's short_name, then name
//   3. its title, the app's part of it (titleName)
//   4. package.json's name, without its scope
//
// A name a starter came with ("Vite + React + TS") is no name, wherever it
// stands. With none, null: the garden shows the app's folder, as graph.name
import { readFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { nextMetadata, readPages, rootRouteHead, tagsOf } from "./app-head.mjs";

const PAGE_NAMES = ["application-name", "apple-mobile-web-app-title", "og:site_name"];
const MANIFESTS = ["app", "src/app", "public", "static"].flatMap((dir) => ["manifest.json", "manifest.webmanifest", "site.webmanifest"].map((file) => `${dir}/${file}`));
// A title without a short part of its own is a sentence, not a name
const MAX_TITLE = 40;

// Compared without case, accents, spaces or marks: "My-App" is "my app"
const keyOf = (s) => s.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
// What starters call an app before anyone named it, and what a workspace
// folder or a first page is called in any app
const STARTER = new Set([
  "createnextapp", "nextapp", "nextjsapp", "mynextapp", "nextjs", "reactapp", "createreactapp", "reactrouterapp", "newreactrouterapp",
  "remixapp", "newremixapp", "nuxtapp", "svelteapp", "sveltekitapp", "vueapp", "solidapp", "solidstart", "astro", "astrobasics",
  "tanstackstart", "tanstackstartts", "tanstackstartstarter", "viteapp", "viteproject",
  "lovableapp", "lovableproject", "lovablegeneratedproject", "v0app", "myv0project", "restexpress",
  "myapp", "myproject", "app", "web", "webapp", "website", "site", "frontend", "client", "ui", "main", "root", "monorepo", "workspace",
  "home", "homepage", "index", "welcome", "untitled", "document",
]);
const VITE_STARTER = /^vite(?:react|vue|svelte|solid|preact|lit|vanilla)?(?:swc|shadcn|tailwind|typescript|ts|js)*$/;

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", middot: "·", bull: "•" };
const codePoint = (n, whole) => { try { return String.fromCodePoint(n); } catch { return whole; } };
const decoded = (s) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, dec, name) =>
  hex ? codePoint(parseInt(hex, 16), whole) : dec ? codePoint(Number(dec), whole) : ENTITIES[name.toLowerCase()] ?? whole);

// A name as it is shown, or null for none: a slot filled in by a build
// (%VITE_TITLE%, <%= title %>, {{ title }}) is none
function clean(value) {
  if (typeof value !== "string") return null;
  const name = value.replace(/\s+/g, " ").trim(), key = keyOf(name);
  return !key || /%[\w.]+%|<%|\{\{|\$\{/.test(name) || STARTER.has(key) || VITE_STARTER.test(key) ? null : name;
}

// The app's part of a title: of "Name - what it does", the part that is the
// package's name, else the first that is a name
export function titleName(title, packageName = null) {
  if (!clean(title)) return null;
  const parts = title.split(/\s+[-–—|·•:]+\s+|:\s+|\|/).map(clean).filter(Boolean);
  const own = packageName && parts.find((p) => keyOf(p) === keyOf(packageName));
  return own || (parts[0]?.length <= MAX_TITLE ? parts[0] : null);
}

export async function readAppName(dir) {
  const root = resolve(dir);
  const json = async (file) => {
    const path = resolve(root, file);
    if (!path.startsWith(root + sep)) return null;
    return readFile(path, "utf8").then((text) => JSON.parse(text.replace(/^﻿/, ""))).catch(() => null);
  };
  const pages = await readPages(root), next = await nextMetadata(root), routed = await rootRouteHead(root);

  for (const { html } of pages) {
    const metas = tagsOf(html, "meta").map((attr) => ({ name: (attr("name") ?? attr("property") ?? "").toLowerCase(), content: decoded(attr("content") ?? "") }));
    for (const wanted of PAGE_NAMES) for (const m of metas) if (m.name === wanted && clean(m.content)) return clean(m.content);
  }
  for (const value of [next?.applicationName, next?.appleWebApp?.title, next?.openGraph?.siteName]) if (clean(value)) return clean(value);

  for (const wanted of PAGE_NAMES) for (const m of routed?.meta ?? []) if ((m.name ?? m.property) === wanted && clean(m.content)) return clean(m.content);

  // The manifest a page links, then where frameworks serve one
  const linked = pages.flatMap(({ page, html }) => tagsOf(html, "link")
    .filter((attr) => (attr("rel") ?? "").toLowerCase().split(/\s+/).includes("manifest"))
    .map((attr) => (attr("href") ?? "").split(/[?#]/)[0])
    .filter((href) => href && !/^[a-z][\w+.-]*:|^\/\//i.test(href))
    .flatMap((href) => { const at = href.replace(/^\//, ""); return [`public/${at}`, `static/${at}`, href.startsWith("/") ? at : join(dirname(page), at)]; }));
  for (const file of [...linked, ...MANIFESTS]) {
    const manifest = await json(file);
    for (const value of [manifest?.short_name, manifest?.name]) if (clean(value)) return clean(value);
  }

  const packaged = (await json("package.json"))?.name;
  const packageName = typeof packaged === "string" ? clean(packaged.replace(/^@[^/]+\//, "")) : null;
  // Next.js's "%s | Name" holds the name alone, so it goes before a title
  const title = next?.title, template = typeof title?.template === "string" ? title.template.replace("%s", "").replace(/^[\s\-–—|·•:]+|[\s\-–—|·•:]+$/g, "") : null;
  const titles = [...pages.map(({ html }) => decoded(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "")), template, typeof title === "string" ? title : null, title?.absolute, title?.default, ...(routed?.meta ?? []).map((m) => m.title)];
  for (const t of titles) { const name = titleName(t, packageName); if (name) return name; }
  return packageName;
}
