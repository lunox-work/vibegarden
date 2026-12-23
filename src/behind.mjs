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
// A page calls a part when its code names it: a string like "/api/plans/" or
// `/api/plans/${id}`, functions.invoke("name"), .from("table") or
// .rpc("name"), in its own files or in what they import by name (an API
// client's getPlans), followed by src/code-reach.mjs. A part most pages reach
// through shared code alone (who is signed in, asked by a menu) dates none
import ts from "typescript";
import { codeReach, HOLE, routeCall, routeUnit, SERVER_LIB } from "./code-reach.mjs";
import { resolveImport } from "./routes/imports.mjs";
import { bracketSegment, isGroup, paramIn, segmentPattern } from "./routes/paths.mjs";
import { isSource, SOURCE } from "./source-files.mjs";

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
      continue;
    }
    // SvelteKit's +server files, and Nuxt's server/api
    m = /^src\/routes\/(.*?)\/?\+server\.[jt]s$/.exec(f);
    if (m) { out.push({ path: "/" + m[1].split("/").filter((p) => p && !isGroup(p)).map(bracketSegment).join("/"), file: f }); continue; }
    m = /^(?:src\/)?server\/(api|routes)\/(.+?)(?:\.(?:get|post|put|patch|delete|head|options))?\.[cm]?[jt]s$/.exec(f);
    if (m && files.has?.("nuxt.config.ts")) {
      const parts = m[2].split("/");
      if (parts.at(-1) === "index") parts.pop();
      out.push({ path: "/" + [...(m[1] === "api" ? ["api"] : []), ...parts].map(bracketSegment).join("/"), file: f });
    }
  }
  return out;
}

// Routes declared on a server's app or router (routeCall, src/code-reach.mjs)
async function serverRoutes(ctx, files) {
  const out = [];
  for (const f of files) {
    if (!isSource(f)) continue;
    const text = await ctx.read(f);
    if (!text || !SERVER_LIB.test(text)) continue;
    const source = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true);
    (function visit(node) {
      const path = routeCall(node);
      if (path) out.push({ path, file: f, unit: routeUnit(node), mounted: true });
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

// Every part there is, one for each place that makes it: { kind, name, own,
// unit?: the one route of its file that it is, mounted?, rpc? }
export async function everyPart(ctx) {
  const files = ctx.files, parts = [];
  for (const r of fileRoutes(files)) parts.push({ kind: "api", name: r.path, own: [r.file] });
  for (const r of await serverRoutes(ctx, files)) parts.push({ kind: "api", name: r.path, own: [r.file], unit: r.unit, mounted: true });
  for (const [name, own] of edgeFunctions(files)) parts.push({ kind: "function", name, own });
  const { tables, functions } = await migrations(ctx, files);
  for (const [name, own] of tables) parts.push({ kind: "table", name, own: [...own] });
  for (const [name, own] of functions) parts.push({ kind: "function", name, own: [...own], rpc: true });
  return parts;
}
// Every part, each with its own files: what is only its own, never what
// another part or a page also reaches
export async function backendParts(ctx, pageReach = new Set()) {
  const has = (f) => ctx.has(f), parts = await everyPart(ctx);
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

// Which of some parts a page's code calls, from what it reached
// (src/code-reach.mjs): keys "kind:name"
export function partsCalled({ keys, paths }, parts) {
  const found = new Set(), apis = parts.filter((p) => p.kind === "api");
  for (const p of parts) if (p.kind !== "api" && keys.has(`${p.kind}:${p.name.toLowerCase()}`)) found.add(`${p.kind}:${p.name}`);
  for (const said of paths) {
    const path = apis.length ? pathIn(said) : null;
    if (path) for (const p of apis) if (matches(p.name, path, p.mounted)) found.add(`api:${p.name}`);
  }
  return found;
}

// route path → the parts its code calls: [{ kind, name, files }]
export async function pageParts(ctx, owned, parts) {
  const out = new Map();
  if (!parts.length) return out;
  const byKey = new Map(parts.map((p) => [`${p.kind}:${p.name}`, p])), reach = codeReach(ctx);
  const all = new Map(), own = new Map(), through = new Map();
  for (const [path, files] of owned) {
    const pages = owned.reach?.get(path)?.own ?? files, start = pages.length ? pages : files;
    const found = partsCalled(await reach.from(start.map((file) => ({ file }))), parts);
    all.set(path, found);
    own.set(path, partsCalled(await ownCalls(reach, files), parts));
    for (const key of found) if (!own.get(path).has(key)) through.set(key, (through.get(key) ?? 0) + 1);
  }
  const most = Math.max(3, owned.size / 2);
  for (const [path, found] of all) {
    const keys = [...new Set([...own.get(path), ...[...found].filter((key) => own.get(path).has(key) || through.get(key) <= most)])];
    if (keys.length) out.set(path, keys.sort().map((k) => byKey.get(k)));
  }
  return out;
}
// What a page's own files spell out themselves, whether or not anything uses it
async function ownCalls(reach, files) {
  const keys = new Set(), paths = new Set();
  for (const file of files) for (const unit of (await reach.at(file))?.units ?? []) {
    for (const key of unit.read.keys) keys.add(key);
    for (const { text } of unit.read.strings) paths.add(text.replace(/\u0001\w+\u0001/g, HOLE));
  }
  return { keys, paths };
}
