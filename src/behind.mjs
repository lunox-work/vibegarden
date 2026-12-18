// The code behind each page: the backend parts its own code calls, read
// from the code alone (no browser, no network), so a change to an API route,
// an edge function or a table can date the pages that use it
// (src/last-change.mjs reads the dates).
//
// A part is one thing a page can call:
//   api:      an address the app answers itself. Next.js route handlers
//             (app/**/route.*, pages/api/**), Vercel's api/ folder, and
//             routes declared on an Express, Hono or Fastify app or router
//   function: a Supabase edge function (supabase/functions/<name>/), or a
//             database function a page calls with .rpc("name")
//   table:    a table in the Supabase migrations
// A part's files are its own (the route file, the function's folder, a
// migration) plus what only they import. A file two parts share, like one
// server file declaring every route or a migration that makes every table,
// belongs to none, as a shared file belongs to no page: one edit there
// would otherwise light every page at once.
//
// A page calls a part when the page's own files (src/last-change.mjs
// pageFiles) name it: a string like "/api/plans/" or `/api/plans/${id}`,
// functions.invoke("name"), .from("table") or .rpc("name"). Calls in shared
// files (an API client every page imports) count for no page
import ts from "typescript";
import { resolveImport } from "./routes/imports.mjs";
import { bracketSegment, isGroup, paramIn, segmentPattern } from "./routes/paths.mjs";
import { isSource, SOURCE } from "./source-files.mjs";

// A template's ${...}: matches a parameter, never a fixed segment
const HOLE = "\u0000";
const segs = (path) => path.split("/").filter(Boolean);

// ---------- Parts ---------------------------------------------------------------------------------

// app/**/route.* and pages/api/** (Next.js), api/** (Vercel)
function fileRoutes(files) {
  const out = [];
  for (const f of files) {
    if (!isSource(f)) continue;
    let m = /^(?:src\/)?app\/(.*?)\/?route\.[cm]?[jt]sx?$/.exec(f);
    if (m) {
      const parts = m[1].split("/").filter((p) => p && !isGroup(p) && !p.startsWith("@") && !p.startsWith("_"));
      out.push({ path: "/" + parts.map(bracketSegment).join("/"), file: f });
      continue;
    }
    m = /^(?:(?:src\/)?pages\/)?api\/(.+)\.[cm]?[jt]sx?$/.exec(f);
    if (m && !m[1].split("/").some((p) => p.startsWith("_"))) {
      const parts = m[1].split("/");
      if (parts.at(-1) === "index") parts.pop();
      out.push({ path: "/" + ["api", ...parts].map(bracketSegment).join("/"), file: f });
    }
  }
  return out;
}

// app.get("/api/posts", ...), router.post(...), server.route(...): in files
// that load a server library
const SERVER_LIB = /from\s+["'](?:express|hono|fastify|@hono\/[\w-]+|koa-router|@koa\/router)["']|require\(\s*["'](?:express|fastify|koa-router)["']\s*\)/;
const VERBS = new Set(["get", "post", "put", "patch", "delete", "all", "head", "options"]);
async function serverRoutes(ctx, files) {
  const out = [];
  for (const f of files) {
    if (!isSource(f)) continue;
    const text = await ctx.read(f);
    if (!text || !SERVER_LIB.test(text)) continue;
    const source = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true);
    (function visit(node) {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && VERBS.has(node.expression.name.text)) {
        const first = node.arguments[0];
        if (first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) && first.text.startsWith("/") && node.arguments.length > 1) {
          out.push({ path: first.text.replace(/\/+$/, "") || "/", file: f, mounted: true });
        }
      }
      ts.forEachChild(node, visit);
    })(source);
  }
  return out;
}

// supabase/functions/<name>/**; _shared is code the functions share
function edgeFunctions(files) {
  const byName = new Map();
  for (const f of files) {
    const m = /^supabase\/functions\/([^/]+)\/.+/.exec(f);
    if (!m || m[1].startsWith("_")) continue;
    if (!byName.has(m[1])) byName.set(m[1], []);
    byName.get(m[1]).push(f);
  }
  return byName;
}

// Tables and database functions each migration touches
const NAME = String.raw`(?:"?(?:public|[a-z_][\w]*)"?\.)?"?([a-z_][\w]*)"?`;
const TABLE_SQL = [
  new RegExp(String.raw`\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?${NAME}`, "gi"),
  new RegExp(String.raw`\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${NAME}`, "gi"),
  new RegExp(String.raw`\bcreate\s+(?:or\s+replace\s+)?(?:policy|trigger)\s+(?:"[^"]+"|[\w]+)[\s\S]{0,400}?\bon\s+${NAME}`, "gi"),
  new RegExp(String.raw`\bcreate\s+(?:unique\s+)?index\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?(?:"[^"]+"|[\w]+)?\s*on\s+${NAME}`, "gi"),
];
const FUNCTION_SQL = new RegExp(String.raw`\bcreate\s+(?:or\s+replace\s+)?function\s+${NAME}`, "gi");
async function migrations(ctx, files) {
  const tables = new Map(), functions = new Map();
  const add = (map, name, f) => { if (!map.has(name)) map.set(name, new Set()); map.get(name).add(f); };
  for (const f of files) {
    if (!/^supabase\/migrations\/[^/]+\.sql$/.test(f)) continue;
    const text = (await ctx.read(f)) ?? "";
    const sql = text.replace(/--[^\n]*/g, "");
    for (const re of TABLE_SQL) for (const m of sql.matchAll(re)) add(tables, m[1].toLowerCase(), f);
    for (const m of sql.matchAll(FUNCTION_SQL)) add(functions, m[1].toLowerCase(), f);
  }
  return { tables, functions };
}

// Every part, each with its own files: what is only its own, never what
// another part or a page also reaches
export async function backendParts(ctx, pageReach = new Set()) {
  const files = ctx.files;
  const has = (f) => ctx.has(f);
  const parts = [];
  for (const r of fileRoutes(files)) parts.push({ kind: "api", name: r.path, own: [r.file] });
  for (const r of await serverRoutes(ctx, files)) parts.push({ kind: "api", name: r.path, own: [r.file], mounted: true });
  for (const [name, own] of edgeFunctions(files)) parts.push({ kind: "function", name, own });
  const { tables, functions } = await migrations(ctx, files);
  for (const [name, own] of tables) parts.push({ kind: "table", name, own: [...own] });
  for (const [name, own] of functions) parts.push({ kind: "function", name, own: [...own], rpc: true });
  if (!parts.length) return [];

  // What each part's script files import, followed through the app
  const imports = new Map();
  async function importsOf(file) {
    if (!imports.has(file)) {
      const text = SOURCE.test(file) ? await ctx.read(file) : null;
      const targets = [];
      if (text) for (const { fileName } of ts.preProcessFile(text, true, true).importedFiles) {
        const target = resolveImport(file, fileName, has, ctx.aliases ?? []);
        if (target && !targets.includes(target)) targets.push(target);
      }
      imports.set(file, targets);
    }
    return imports.get(file);
  }
  // The walk stops at another part's own file: a server's main file that
  // mounts every router doesn't make the routers' files its own too
  const declaring = new Set(parts.flatMap((p) => p.own));
  for (const part of parts) {
    const seen = new Set(part.own), queue = [...part.own];
    while (queue.length) for (const next of await importsOf(queue.shift())) if (!seen.has(next) && !declaring.has(next)) { seen.add(next); queue.push(next); }
    part.reach = seen;
  }
  // The same file named by two parts of one kind and name (a route file
  // that answers GET and POST) is still one part's
  const keyOf = (p) => `${p.kind}:${p.name}`;
  const merged = new Map();
  for (const part of parts) {
    const key = keyOf(part);
    if (merged.has(key)) { const m = merged.get(key); for (const f of part.reach) m.reach.add(f); m.own.push(...part.own); m.mounted ||= part.mounted; continue; }
    merged.set(key, { ...part, reach: new Set(part.reach) });
  }
  const owners = new Map();
  for (const part of merged.values()) for (const f of part.reach) owners.set(f, (owners.get(f) ?? new Set()).add(keyOf(part)));
  const out = [];
  for (const part of merged.values()) {
    const own = [...part.reach].filter((f) => owners.get(f).size === 1 && !pageReach.has(f)).sort();
    if (own.length) out.push({ kind: part.kind, name: part.name, files: own, ...(part.mounted ? { mounted: true } : {}), ...(part.rpc ? { rpc: true } : {}) });
  }
  return out;
}

// ---------- Calls ---------------------------------------------------------------------------------

// Every string a file spells out: literals, and templates with HOLE where
// their ${...} go, so `/api/plans/${id}` reads "/api/plans/\0"
function stringsOf(source) {
  const out = [];
  (function visit(node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) out.push(node.text);
    else if (ts.isTemplateExpression(node)) out.push(node.head.text + node.templateSpans.map((s) => HOLE + s.literal.text).join(""));
    ts.forEachChild(node, visit);
  })(source);
  return out;
}
// The path in a string that names an address: "/api/x?y", "${BASE}/api/x",
// "https://host/api/x" all give "/api/x"
function pathIn(text) {
  let s = text.replace(/^[^/]*?:\/\/[^/]+/, "");
  if (s.startsWith(HOLE)) s = s.slice(1);
  if (!s.startsWith("/") || s.startsWith("//")) return null;
  s = s.split(/[?#\s]/)[0].replace(/\/+$/, "");
  return s && s !== "/" ? s : null;
}
// A concrete path (with HOLEs) against a part's pattern: a fixed segment
// must be spelt the same, a parameter takes any one segment, a catch-all
// the rest. A server route mounted under a prefix (app.use("/api", router))
// may match the end of the path
function matches(pattern, path, mounted) {
  const want = segs(pattern), got = segs(path);
  const at = (offset) => {
    for (let i = 0; i < want.length; i++) {
      const w = want[i], g = got[offset + i];
      const kind = paramIn(w);
      if (kind === "rest") return offset + i < got.length;
      if (g == null) return false;
      if (kind === "all") continue;
      // A parameter beside fixed text (@:user) takes what the text leaves
      if (kind === "part" ? !new RegExp(`^${segmentPattern(w)}$`).test(g) : g !== w) return false;
    }
    return offset + want.length === got.length;
  };
  if (at(0)) return true;
  // Only patterns with a fixed segment, so "/:id" alone matches nothing extra
  if (!mounted || !want.some((w) => !["all", "rest"].includes(paramIn(w)))) return false;
  for (let o = 1; o < got.length; o++) if (at(o)) return true;
  return false;
}

const INVOKE = /\bfunctions\s*\.\s*invoke\s*(?:<[^>]*>)?\s*\(\s*["'`]([\w-]+)["'`]/g;
const FROM = /(?<!storage\s*)\.\s*from\s*(?:<[^>]*>)?\s*\(\s*["'`]([\w-]+)["'`]/g;
const RPC = /\.\s*rpc\s*(?:<[^>]*>)?\s*\(\s*["'`]([\w-]+)["'`]/g;
const FUNCTION_URL = /\/functions\/v1\/([\w-]+)/;

// The parts one file's code calls, as keys "kind:name"
async function callsIn(ctx, file, parts) {
  const found = new Set();
  if (!SOURCE.test(file)) return found;
  const text = await ctx.read(file);
  if (!text) return found;
  const apis = parts.filter((p) => p.kind === "api"), byKey = new Set(parts.map((p) => `${p.kind}:${p.name}`));
  if (apis.length || parts.some((p) => p.kind === "function" && !p.rpc)) {
    const source = await ctx.parse?.(file) ?? ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    for (const s of stringsOf(source)) {
      const fn = FUNCTION_URL.exec(s);
      if (fn && byKey.has(`function:${fn[1]}`)) { found.add(`function:${fn[1]}`); continue; }
      const path = pathIn(s);
      if (!path) continue;
      for (const p of apis) if (matches(p.name, path, p.mounted)) found.add(`api:${p.name}`);
    }
  }
  for (const m of text.matchAll(INVOKE)) if (byKey.has(`function:${m[1]}`)) found.add(`function:${m[1]}`);
  for (const m of text.matchAll(FROM)) if (byKey.has(`table:${m[1].toLowerCase()}`)) found.add(`table:${m[1].toLowerCase()}`);
  for (const m of text.matchAll(RPC)) if (byKey.has(`function:${m[1].toLowerCase()}`)) found.add(`function:${m[1].toLowerCase()}`);
  return found;
}

// route path → the parts its own files call: [{ kind, name, files }]
export async function pageParts(ctx, owned, parts) {
  const out = new Map();
  if (!parts.length) return out;
  const byKey = new Map(parts.map((p) => [`${p.kind}:${p.name}`, p]));
  const cache = new Map();
  for (const [path, files] of owned) {
    const keys = new Set();
    for (const f of files) {
      if (!cache.has(f)) cache.set(f, await callsIn(ctx, f, parts));
      for (const k of cache.get(f)) keys.add(k);
    }
    if (keys.size) out.set(path, [...keys].sort().map((k) => byKey.get(k)));
  }
  return out;
}
