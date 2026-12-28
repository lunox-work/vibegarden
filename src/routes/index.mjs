// Pages from the framework's own routing. findApp picks the app and the
// frameworks it uses; each framework's adapter turns the app's files into
// routes; the routes are merged by path in a fixed order. Same commit, same
// routes. An app no adapter recognises gets no routes here, and the scan
// falls back to guessing from paths in the code
import { isOutside } from "../app-paths.mjs";
import { appContext, byCodeUnit, ignoredIn, walk } from "./files.mjs";
import { findApp } from "./detect.mjs";
import { tsconfigAliases, viteAliases } from "./imports.mjs";
import { astro, next, nuxt, sveltekit } from "./file-routers.mjs";
import ts from "typescript";
import { reactRouterFramework, redirectOnly, routerCode, tanstack } from "./code-routers.mjs";

// A page's file that does nothing but send the browser on: Next's
// export default function Page() { redirect("/new") }, and the same in a
// component a router names. Where to, or null
async function fileRedirect(ctx, file) {
  const text = await ctx.read(file);
  // Only a short file can be one, so a large page is never parsed for it
  if (!text || text.length > 1500 || !/redirect\s*\(|<Navigate\b|<Redirect\b/i.test(text)) return null;
  const source = await ctx.parse(file);
  const named = (name) => source.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === name) ?? source.statements.filter(ts.isVariableStatement).flatMap((s) => [...s.declarationList.declarations]).find((d) => d.name.getText() === name)?.initializer;
  for (const s of source.statements) {
    if (ts.isFunctionDeclaration(s) && ts.getCombinedModifierFlags(s) & ts.ModifierFlags.Default) return redirectOnly(s);
    if (ts.isExportAssignment(s)) return redirectOnly(ts.isIdentifier(s.expression) ? named(s.expression.text) : s.expression);
  }
  return null;
}

const ADAPTERS = [next, reactRouterFramework, tanstack, sveltekit, nuxt, astro, routerCode];

// fileLimit: how many files were read when the app has more, else null.
// laid: files as they were in another version, laid over those on disk: path
// in the app → its text, or null where it wasn't there.
// fs: a version's files where they aren't on disk (readFile, readdir and stat
// as node:fs/promises has them, src/change-tree.mjs): every file in it is the
// version's own, so git is asked for none it ignores
export async function readRoutes(repo, { app = null, readdir, limit = 20000, laid = null, fs = null } = {}) {
  const found = await findApp(repo, app, fs ?? undefined);
  let fileLimit = null;
  let files = await walk(found.dir, { readdir: fs?.readdir ?? readdir, limit, skip: fs ? new Set() : await ignoredIn(found.dir), onLimit: () => { fileLimit = limit; } });
  if (laid) files = [...new Set([...files.filter((f) => laid.get(f) !== null), ...[...laid].filter(([f, text]) => text !== null && !isOutside(f)).map(([f]) => f)])].sort(byCodeUnit);
  const ctx = appContext(found.dir, files, laid ?? undefined, fs?.readFile);
  ctx.aliases = await tsconfigAliases(ctx.read);
  // Those its Vite config gives, and those a framework sets in a config it generates, which the app's
  // own tsconfig only extends: SvelteKit's $lib, Nuxt's ~ and @ (its source
  // at the root, or in app/ from Nuxt 4)
  const framed = await viteAliases(ctx.read);
  if (found.frameworks.includes("sveltekit")) framed.push({ prefix: "$lib", exact: true, targets: ["src/lib"] }, { prefix: "$lib/", exact: false, targets: ["src/lib/"] });
  if (found.frameworks.includes("nuxt")) for (const prefix of ["~/", "@/"]) framed.push({ prefix, exact: false, targets: ["app/", ""] });
  for (const alias of framed) if (!ctx.aliases.some((a) => a.prefix === alias.prefix)) ctx.aliases.push(alias);
  ctx.aliases.sort((a, b) => b.prefix.length - a.prefix.length);
  const prefix = found.rel ? `${found.rel}/` : "";
  const byPath = new Map(), redirects = new Map();
  const used = [];
  for (const adapter of ADAPTERS) {
    if (!found.frameworks.includes(adapter.name)) continue;
    const routes = await adapter.read(ctx);
    if (routes.length) used.push(adapter.name);
    for (const r of routes) {
      // A hidden folder is never a page a person visits: /.well-known/*,
      // a builder's own /.lovable/oauth/consent
      if (r.path.split("/").some((p) => p.startsWith("."))) continue;
      // An address that only leads to another is no page: kept apart, with
      // where it leads, unless another route shows something there
      const to = r.redirect ?? (r.component && r.kind !== "route-config" ? await fileRedirect(ctx, r.component) : null);
      if (to !== null && r.path !== "/") { if (!redirects.has(r.path)) redirects.set(r.path, { path: r.path, to: to || null, evidence: [{ file: prefix + r.file, line: r.line, kind: r.kind }] }); continue; }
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
    // A layout with its page's own address was read after the page, maybe
    if (r.layouts && !(r.layouts = r.layouts.filter((l) => !r.files.includes(l))).length) delete r.layouts;
  }
  return { dir: found.dir, app: found.rel, frameworks: used, detected: found.frameworks, files, fileLimit, ctx, routes, redirects: [...redirects.values()].filter((r) => !byPath.has(r.path)).sort((a, b) => byCodeUnit(a.path, b.path)) };
}
