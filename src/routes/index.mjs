// Pages from the framework's own routing. findApp picks the app and the
// frameworks it uses; each framework's adapter turns the app's files into
// routes; the routes are merged by path in a fixed order. Same commit, same
// routes. An app no adapter recognises gets no routes here, and the scan
// falls back to guessing from paths in the code
import { appContext, byCodeUnit, ignoredIn, walk } from "./files.mjs";
import { findApp } from "./detect.mjs";
import { tsconfigAliases } from "./imports.mjs";
import { astro, next, nuxt, sveltekit } from "./file-routers.mjs";
import { reactRouterFramework, routerCode, tanstack } from "./code-routers.mjs";

const ADAPTERS = [next, reactRouterFramework, tanstack, sveltekit, nuxt, astro, routerCode];

// Framework names in words, for a person or an agent reading flow.json
export const FRAMEWORK_NAMES = {
  next: "Next.js", "react-router-framework": "React Router routes", tanstack: "TanStack Router",
  sveltekit: "SvelteKit", nuxt: "Nuxt", astro: "Astro", "router-code": "router code",
};

// fileLimit: how many files were read when the app has more, else null
export async function readRoutes(repo, { app = null, readdir, limit = 20000 } = {}) {
  const found = await findApp(repo, app);
  let fileLimit = null;
  const files = await walk(found.dir, { readdir, limit, skip: await ignoredIn(found.dir), onLimit: () => { fileLimit = limit; } });
  const ctx = appContext(found.dir, files);
  ctx.aliases = await tsconfigAliases(ctx.read);
  // The aliases a framework sets in a config it generates, which the app's
  // own tsconfig only extends: SvelteKit's $lib, Nuxt's ~ and @ (its source
  // at the root, or in app/ from Nuxt 4)
  const framed = [];
  if (found.frameworks.includes("sveltekit")) framed.push({ prefix: "$lib", exact: true, targets: ["src/lib"] }, { prefix: "$lib/", exact: false, targets: ["src/lib/"] });
  if (found.frameworks.includes("nuxt")) for (const prefix of ["~/", "@/"]) framed.push({ prefix, exact: false, targets: ["app/", ""] });
  for (const alias of framed) if (!ctx.aliases.some((a) => a.prefix === alias.prefix)) ctx.aliases.push(alias);
  ctx.aliases.sort((a, b) => b.prefix.length - a.prefix.length);
  const prefix = found.rel ? `${found.rel}/` : "";
  const byPath = new Map();
  const used = [];
  for (const adapter of ADAPTERS) {
    if (!found.frameworks.includes(adapter.name)) continue;
    const routes = await adapter.read(ctx);
    if (routes.length) used.push(adapter.name);
    for (const r of routes) {
      const entry = byPath.get(r.path) ?? { path: r.path, evidence: [], files: [] };
      const evidence = { file: prefix + r.file, line: r.line, kind: r.kind };
      if (!entry.evidence.some((e) => e.file === evidence.file && e.line === evidence.line)) entry.evidence.push(evidence);
      if (r.component && !entry.files.includes(prefix + r.component)) entry.files.push(prefix + r.component);
      // What shows round the page: its layouts' files, reached, not its own
      for (const l of r.layouts ?? []) if (!(entry.layouts ??= []).includes(prefix + l) && !entry.files.includes(prefix + l)) entry.layouts.push(prefix + l);
      byPath.set(r.path, entry);
    }
  }
  const routes = [...byPath.values()].sort((a, b) => byCodeUnit(a.path, b.path));
  for (const r of routes) {
    r.evidence.sort((a, b) => byCodeUnit(a.file, b.file) || a.line - b.line);
    r.files.sort(byCodeUnit);
  }
  return { dir: found.dir, app: found.rel, frameworks: used, detected: found.frameworks, files, fileLimit, ctx, routes };
}
