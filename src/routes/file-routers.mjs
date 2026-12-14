// Frameworks whose pages are files: the address is the file's folder path.
// Nothing here is parsed, so these read in milliseconds. Each route keeps
// its page file, which component tests are placed by
import { bracketSegment, isGroup, joinPath } from "./paths.mjs";

const route = (path, file, kind) => ({ path, file, line: 1, kind, component: file });
const under = (files, bases) => bases.flatMap((base) => files.filter((f) => f.startsWith(`${base}/`)).map((f) => [base, f.slice(base.length + 1)]));

// app/**/page.* : (group) and @slot folders add nothing; _private folders,
// intercepting routes and api/ are not pages
const NEXT_APP_PAGE = /^page\.(?:[cm]?[jt]sx?|mdx)$/;
// pages/** : _app, _document, _error and api/ are not pages
const NEXT_PAGES_FILE = /\.(?:[cm]?[jt]sx?|mdx)$/;
export const next = {
  name: "next",
  async read({ files }) {
    const routes = [];
    for (const [base, rest] of under(files, ["app", "src/app"])) {
      const parts = rest.split("/"), name = parts.pop();
      if (!NEXT_APP_PAGE.test(name) || parts[0] === "api") continue;
      if (parts.some((p) => p.startsWith("_") || /^\(\.{1,3}\)/.test(p))) continue;
      routes.push(route(joinPath(...parts.filter((p) => !isGroup(p) && !p.startsWith("@")).map(bracketSegment)), `${base}/${rest}`, "next-app"));
    }
    for (const [base, rest] of under(files, ["pages", "src/pages"])) {
      if (!NEXT_PAGES_FILE.test(rest) || /\.(?:test|spec)\./.test(rest)) continue;
      const parts = rest.replace(NEXT_PAGES_FILE, "").split("/");
      if (parts[0] === "api" || parts.some((p) => p.startsWith("_")) || ["404", "500"].includes(parts.join("/"))) continue;
      if (parts.at(-1) === "index") parts.pop();
      routes.push(route(joinPath(...parts.map(bracketSegment)), `${base}/${rest}`, "next-pages"));
    }
    return routes;
  },
};

// src/routes/**/+page.svelte
export const sveltekit = {
  name: "sveltekit",
  async read({ files }) {
    return under(files, ["src/routes"]).filter(([, rest]) => /(?:^|\/)\+page\.svelte$/.test(rest)).map(([base, rest]) => {
      const parts = rest.split("/").slice(0, -1).filter((p) => !isGroup(p)).map(bracketSegment);
      return route(joinPath(...parts), `${base}/${rest}`, "sveltekit");
    });
  },
};

// pages/**/*.vue (app/pages in Nuxt 4)
export const nuxt = {
  name: "nuxt",
  async read({ files }) {
    return under(files, ["pages", "app/pages"]).filter(([, rest]) => rest.endsWith(".vue")).map(([base, rest]) => {
      const parts = rest.replace(/\.vue$/, "").split("/").filter((p) => !isGroup(p));
      if (parts.at(-1) === "index") parts.pop();
      return route(joinPath(...parts.map(bracketSegment)), `${base}/${rest}`, "nuxt");
    });
  },
};

// src/pages/**/*.{astro,md,mdx}; .js and .ts files there are endpoints
export const astro = {
  name: "astro",
  async read({ files }) {
    return under(files, ["src/pages"]).filter(([, rest]) => /\.(?:astro|mdx?)$/.test(rest) && !rest.split("/").some((p) => p.startsWith("_"))).map(([base, rest]) => {
      const parts = rest.replace(/\.(?:astro|mdx?)$/, "").split("/");
      if (parts.at(-1) === "index") parts.pop();
      // The site's own error pages answer with their error: not pages to open
      if (["404", "500"].includes(parts.join("/"))) return null;
      return route(joinPath(...parts.map(bracketSegment)), `${base}/${rest}`, "astro");
    }).filter(Boolean);
  },
};
