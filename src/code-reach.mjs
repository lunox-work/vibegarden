// What a page's code reaches, followed by name and not by file: from a file
// into each function, constant or method it imports, and on from there. A
// page that imports listProjects from a file doesn't reach countProjects
// beside it, so a change to that one isn't the page's. Read from the code
// alone, with no browser. Where a name can't be followed (a module handed on
// whole, a component file) all of the file counts: a page too many, never
// one too few.
//
// A unit is what is followed: a top-level declaration, one method of an
// object written out (api.getPlans), or one route of a server
// (app.get("/api/plans", …)).
// Spec: docs/specs/2026-12-23-backend-changes-design.md
import ts from "typescript";
import { COMPONENT, importsReader, scriptOf } from "./last-change.mjs";
import { hasJsx, parseCode } from "./parse-code.mjs";
import { resolveImport } from "./routes/imports.mjs";
import { SOURCE } from "./source-files.mjs";

const K = ts.SyntaxKind;
// A template's ${...}, in what a file spells out
export const HOLE = "\u0000";
// Packages whose calls answer as they are written to, and refuse nobody by themselves
const REPLIES = /^(?:next\/(?:server|headers|cache)|react|hono|zod|stripe|resend)$/;
const NAMED = "\u0001";
const bare = (node) => { while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression?.(node) || ts.isAwaitExpression(node))) node = node.expression; return node; };
const stringIn = (node) => { node = bare(node); return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null; };

// app.get("/api/posts", …), router.post(…), server.route(…): in files that
// load a server library
export const SERVER_LIB = /from\s+["'](?:express|hono|fastify|elysia|@hono\/[\w-]+|koa-router|@koa\/router)["']|require\(\s*["'](?:express|fastify|koa-router)["']\s*\)/;
const VERBS = new Set(["get", "post", "put", "patch", "delete", "all", "head", "options"]);
export function routeCall(node) {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || !VERBS.has(node.expression.name.text) || node.arguments.length < 2) return null;
  const path = stringIn(node.arguments[0]);
  return path?.startsWith("/") ? path.replace(/\/+$/, "") || "/" : null;
}
export const routeUnit = (node) => `${node.expression.name.text} ${routeCall(node)}`;
// new Hono().get("/a", …).post("/b", …): one of a chain is written after the
// others, and what it hangs on is theirs. skip holds its name and what it is
// given, for the statement they are all in
const hangs = (node) => { let of = node.expression.expression; while (ts.isParenthesizedExpression(of)) of = of.expression; return ts.isCallExpression(of) || ts.isNewExpression(of) ? node.expression.expression : null; };
export const linkIn = (node, skip) => (skip && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && skip.has(node.expression.name) ? node.expression.expression : null);

const bound = (name, out = []) => { if (ts.isIdentifier(name)) out.push(name.text); else for (const e of name.elements) if (!ts.isOmittedExpression(e)) bound(e.name, out); return out; };
// { get: …, post() {…} }: its members, where each can be told apart
function membersOf(node) {
  node = bare(node);
  if (!node || !ts.isObjectLiteralExpression(node) || !node.properties.length) return null;
  const out = new Map();
  let own = false;
  (function walk(n) { if (n.kind === K.ThisKeyword) own = true; else ts.forEachChild(n, walk); })(node);
  if (own) return null;
  for (const p of node.properties) {
    if (!p.name || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) || !(ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isShorthandPropertyAssignment(p))) return null;
    out.set(p.name.text, p);
  }
  return out;
}

// class Orders { constructor(private readonly mail: MailService) {} list() {} }:
// each of its methods, and what its own fields are made of; null for a
// component, and where one method is all there is
function methodsOf(node) {
  if (!node.name || node.heritageClauses?.some((h) => h.types.some((t) => /Component$/.test(t.expression.getText())))) return null;
  const methods = node.members.filter((m) => ts.isMethodDeclaration(m) && m.body && ts.isIdentifier(m.name)), fields = new Map();
  if (methods.length < 2 || new Set(methods.map((m) => m.name.text)).size !== methods.length) return null;
  const typed = (name, type) => { if (type && ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName)) fields.set(name, type.typeName.text); };
  for (const m of node.members) {
    if (ts.isConstructorDeclaration(m)) for (const p of m.parameters) if (p.modifiers?.length && ts.isIdentifier(p.name)) typed(p.name.text, p.type);
    if (ts.isPropertyDeclaration(m) && ts.isIdentifier(m.name)) { const made = m.initializer && bare(m.initializer); if (made && ts.isNewExpression(made) && ts.isIdentifier(made.expression)) fields.set(m.name.text, made.expression.text); else typed(m.name.text, m.type); }
  }
  return { methods, own: { name: node.name.text, fields } };
}
// @Controller("tickets") class … { @Get(":id") one() {} }: "get /tickets/:id"
const decorated = (node, re) => { for (const d of ts.canHaveDecorators(node) ? ts.getDecorators(node) ?? [] : []) { const of = d.expression, m = ts.isCallExpression(of) && ts.isIdentifier(of.expression) ? re.exec(of.expression.text) : null; if (m) return { verb: m[0].toLowerCase(), at: of.arguments[0] ? stringIn(of.arguments[0]) : "" }; } return null; };
export function answersAt(node) {
  const on = ts.isMethodDeclaration(node) && ts.isClassDeclaration(node.parent) ? decorated(node.parent, /^Controller$/) : null, its = on && decorated(node, /^(?:Get|Post|Put|Patch|Delete|All|Head|Options)$/);
  return its && typeof on.at === "string" && typeof its.at === "string" ? { verb: its.verb, path: `/${[on.at, its.at].map((p) => p.replace(/^\/+|\/+$/g, "")).filter(Boolean).join("/")}` } : null;
}

// A file's units: [{ names, node, skip, side, member }], in its order.
// names: what it declares ("default" for an unnamed default export);
// skip: the nodes inside that are units of their own; side: it runs when the
// file is loaded and declares nothing. Imports and types are none
export function unitsIn(source) {
  const units = [], served = SERVER_LIB.test(source.text);
  for (const stmt of source.statements) {
    if (ts.isImportDeclaration(stmt) || ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt) || (ts.isExportDeclaration(stmt)) || stmt.modifiers?.some((m) => m.kind === K.DeclareKeyword)) continue;
    const unit = { names: [], node: stmt, skip: new Set(), side: false };
    units.push(unit);
    if (ts.isVariableStatement(stmt)) {
      for (const d of stmt.declarationList.declarations) bound(d.name, unit.names);
      // A statement cut short as it is typed (`const`) declares nothing
      const [only, more] = stmt.declarationList.declarations, members = only && !more && ts.isIdentifier(only.name) ? membersOf(only.initializer) : null;
      if (members) for (const [name, node] of members) { unit.skip.add(node); units.push({ names: [`${only.name.text}.${name}`], node, skip: new Set(), side: false, member: true }); }
    } else if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) || ts.isEnumDeclaration(stmt)) {
      unit.names.push(stmt.name?.text ?? "default");
      const its = ts.isClassDeclaration(stmt) ? methodsOf(stmt) : null;
      if (its) {
        unit.own = its.own;
        for (const m of its.methods) {
          unit.skip.add(m);
          const answers = answersAt(m);
          units.push({ names: [answers ? `${answers.verb} ${answers.path}` : `${stmt.name.text}.${m.name.text}`], node: m, skip: new Set(), side: false, member: true, own: its.own, ...(answers ? { route: true } : {}) });
        }
      }
    }
    else if (ts.isExportAssignment(stmt)) unit.names.push("default");
    else unit.side = true;
    if (served) (function walk(node) {
      if (routeCall(node)) {
        const on = hangs(node);
        units.push({ names: [routeUnit(node)], node, skip: new Set(on ? [on] : []), side: false, member: true, route: true });
        if (!on) { unit.skip.add(node); return; }
        for (const its of [node.expression.name, ...node.arguments]) unit.skip.add(its);
        walk(on);
        return;
      }
      ts.forEachChild(node, walk);
    })(stmt);
  }
  return units;
}

// ---- What one unit names ----
// Tables, database functions, file buckets and edge functions, as the calls
// that use them are written
const CALLS = [
  ["table", /(?<!\bstorage\s*)\.\s*from\s*(?:<[^>]*>)?\s*\(\s*["'`]([\w-]+)["'`]/g],
  ["function", /\.\s*rpc\s*(?:<[^>]*>)?\s*\(\s*["'`]([\w-]+)["'`]/g],
  ["function", /\bfunctions\s*\.\s*invoke\s*(?:<[^>]*>)?\s*\(\s*["'`]([\w-]+)["'`]/g],
  ["function", /\/functions\/v1\/([\w-]+)/g],
  ["bucket", /\bstorage\s*\.\s*from\s*\(\s*["'`]([\w-]+)["'`]/g],
];
const PRISMA = /\.\s*([a-z]\w*)\s*\.\s*(?:findMany|findUnique|findFirst|findUniqueOrThrow|findFirstOrThrow|create|createMany|createManyAndReturn|update|updateMany|upsert|delete|deleteMany|count|aggregate|groupBy)\s*\(/g;
const RELATIONAL = /\.\s*query\s*\.\s*(\w+)\s*\.\s*(?:findMany|findFirst)\s*\(/g;
// "Update failed:" is no query: each has a word of its own after it
const SQL_TEXT = /^\s*(?:select\b[\s\S]*\bfrom\s|(?:insert|replace)\s+(?:or\s+\w+\s+)?into\s|update\s+\S+\s+(?:(?:as\s+)?\w+\s+)?set\s|delete\s+from\s|with\b[\s\S]*\b(?:select|update|insert|delete)\s)/i, SQL_TABLE = /\b(?:from|into|update|join)\s+(?:"?\w+"?\.)?["'`]?([A-Za-z_]\w*)["'`]?/gi;
export const keysIn = (text) => new Set(CALLS.flatMap(([kind, re]) => [...text.matchAll(re)].map((m) => `${kind}:${m[1].toLowerCase()}`)));

// uses: the names it reads, "x" or "x.y"; strings: what it spells out, each
// with the call it is given to; whole: modules it loads all of; base: the
// address a wrapper puts before what it is given
function readUnit({ node: root, skip, own: cls }, source) {
  const uses = new Set(), strings = [], whole = new Set(), params = new Set();
  let base = null;
  const spelt = (node) => {
    if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((s) => { const of = bare(s.expression); return (ts.isIdentifier(of) ? `${NAMED}${of.text}${NAMED}` : HOLE) + s.literal.text; }).join("");
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === K.PlusToken) { const [a, b] = [node.left, node.right].map((n) => { n = bare(n); return stringIn(n) ?? (ts.isIdentifier(n) ? `${NAMED}${n.text}${NAMED}` : ts.isTemplateExpression(n) || ts.isBinaryExpression(n) ? spelt(n) : HOLE); }); return a === null || b === null ? null : a + b; }
    return stringIn(node);
  };
  (function walk(node, callee) {
    if (skip.has(node) || ts.isTypeNode(node) || ts.isTypeParameterDeclaration(node)) return;
    if (ts.isParameter(node)) for (const name of bound(node.name)) params.add(name);
    if (ts.isIdentifier(node)) { uses.add(node.text); return; }
    if (ts.isPropertyAccessExpression(node)) {
      const of = bare(node.expression);
      if (ts.isIdentifier(of)) uses.add(`${of.text}.${node.name.text}`);
      // this.list(), and this.mail.send() of a field that is a class of its own
      else if (cls && of.kind === K.ThisKeyword) { if (cls.fields.has(node.name.text)) uses.add(cls.fields.get(node.name.text)); else uses.add(`${cls.name}.${node.name.text}`); }
      else if (cls && ts.isPropertyAccessExpression(of) && bare(of.expression).kind === K.ThisKeyword && cls.fields.has(of.name.text)) uses.add(`${cls.fields.get(of.name.text)}.${node.name.text}`);
      else walk(node.expression);
      return;
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node) || (ts.isBinaryExpression(node) && node.operatorToken.kind === K.PlusToken)) {
      const text = spelt(node);
      if (text) strings.push({ text, callee: callee ?? null });
      if (ts.isTemplateExpression(node) || ts.isBinaryExpression(node)) ts.forEachChild(node, (child) => walk(child));
      return;
    }
    if (ts.isCallExpression(node)) {
      const [first] = node.arguments, asked = first && stringIn(first), of = bare(node.expression);
      if (asked !== null && asked !== undefined && (node.expression.kind === K.ImportKeyword || (ts.isIdentifier(of) && of.text === "require"))) { whole.add(asked); return; }
      // axios.create({ baseURL: "/api" })
      if (first && ts.isPropertyAccessExpression(of) && /^(?:create|extend)$/.test(of.name.text) && ts.isObjectLiteralExpression(first)) {
        const at = first.properties.find((p) => ts.isPropertyAssignment(p) && /^(?:baseURL|baseUrl|prefixUrl)$/.test(p.name.getText(source)));
        if (at) base = spelt(bare(at.initializer)) ?? base;
      }
      walk(node.expression);
      const root = ts.isIdentifier(of) ? of.text : ts.isPropertyAccessExpression(of) ? (bare(of.expression).kind === K.ThisKeyword ? "this" : ts.isIdentifier(bare(of.expression)) ? bare(of.expression).text : null) : null;
      node.arguments.forEach((arg, i) => walk(arg, i ? null : root));
      return;
    }
    // Names that are no reading of one: { name: … }, <a name=…>, { name: x } = …
    if (ts.isPropertyAssignment(node)) { if (ts.isComputedPropertyName(node.name)) walk(node.name); walk(node.initializer); return; }
    if (ts.isJsxAttribute(node)) { if (node.initializer) walk(node.initializer); return; }
    if (ts.isBindingElement(node)) { walk(node.name); if (node.initializer) walk(node.initializer); return; }
    ts.forEachChild(node, (child) => walk(child));
  })(root);
  // fetch(`${BASE}${path}`), path being what the function is given
  if (base === null) for (const { text } of strings) {
    const end = new RegExp(`^([\\s\\S]+?)/?${NAMED}(\\w+)${NAMED}$`).exec(text);
    if (end && params.has(end[2])) { base = end[1]; break; }
  }
  const text = source.text.slice(root.getStart(source), root.getEnd());
  // What is a unit of its own inside isn't this one's
  let own = text;
  const from = root.getStart(source);
  for (const node of [...skip].sort((a, b) => b.pos - a.pos)) own = own.slice(0, node.getStart(source) - from) + own.slice(node.getEnd() - from);
  const keys = keysIn(own), tables = new Set();
  for (const { text: said } of strings) if (SQL_TEXT.test(said)) for (const m of said.matchAll(SQL_TABLE)) keys.add(`table:${m[1].toLowerCase()}`);
  for (const m of own.matchAll(PRISMA)) tables.add(`prisma:${m[1]}`);
  for (const m of own.matchAll(RELATIONAL)) tables.add(`drizzle:${m[1]}`);
  return { uses, strings, whole, base, keys, tables };
}

// ---- Tables written in code ----
// export const projects = sqliteTable("projects", …): the table's name in
// the database. made: this file's table makers with a prefix of their own
const TABLE_CALL = /^(?:pg|sqlite|mysql|singlestore|gel)?Table$|^createTable$/;
export const DRIZZLE = /["']drizzle-orm\/[\w-]+-core["']/;
export function tableOf(unit, source) {
  if (!ts.isVariableStatement(unit.node) || !DRIZZLE.test(source.text)) return null;
  const call = bare(unit.node.declarationList.declarations[0]?.initializer), of = call && ts.isCallExpression(call) ? call.expression : null;
  const maker = of && (ts.isIdentifier(of) ? of.text : ts.isPropertyAccessExpression(of) ? of.name.text : null), name = maker && call.arguments[0] ? stringIn(call.arguments[0]) : null;
  if (!name || !(TABLE_CALL.test(maker) || /table$/i.test(maker))) return null;
  // const createTable = pgTableCreator((name) => `shop_${name}`)
  const prefix = new RegExp(`\\b${maker}\\s*=\\s*\\w*TableCreator\\(\\s*\\(?\\w+\\)?\\s*=>\\s*\`(\\w*)\\$\\{\\w+\\}\``).exec(source.text)?.[1] ?? "";
  return (prefix + name).toLowerCase();
}
// Drizzle's relations(projects, …): what joins the tables, and no use of one
const isRelations = (unit, source) => { const call = ts.isVariableStatement(unit.node) && DRIZZLE_ANY.test(source.text) ? bare(unit.node.declarationList.declarations[0]?.initializer) : null; return !!call && ts.isCallExpression(call) && /^(?:relations|defineRelations)$/.test(call.expression.getText(source)); };
const DRIZZLE_ANY = /["']drizzle-orm(?:\/[\w-]+)?["']/;
// Prisma's models, by the name its client gives them: "project" → "projects"
export function prismaModels(text) {
  const out = new Map();
  for (const m of text.matchAll(/^\s*model\s+(\w+)\s*\{([\s\S]*?)^\s*\}/gm)) out.set(m[1][0].toLowerCase() + m[1].slice(1), (/@@map\(\s*(?:name:\s*)?"([^"]+)"/.exec(m[2])?.[1] ?? m[1]).toLowerCase());
  return out;
}

// ---- Followed through the app ----
// What a file imports that holds no code: a stylesheet, a picture, a font, data
const NO_CODE = /\.(?:css|scss|sass|less|styl(?:us)?|pcss|postcss|svg|png|jpe?g|gif|webp|avif|ico|bmp|json|txt|csv|woff2?|ttf|otf|eot|mp[34]|webm|ogg|wav|pdf|wasm)$/i;
const readers = new WeakMap();
// names: false where the tables' names aren't asked for, which every file is read for
export function codeReach(ctx, { names = true } = {}) {
  if (!readers.has(ctx)) readers.set(ctx, makeReach(ctx, names));
  return readers.get(ctx);
}
function makeReach(ctx, names) {
  const { has } = importsReader(ctx), files = new Map();
  const resolve = (from, name) => resolveImport(from, name, has, ctx.aliases ?? []);
  async function readFile(file) {
    const text = await Promise.resolve(ctx.read(file)).catch(() => null);
    if (text === null || text === undefined) return null;
    // Only scripts, components and MDX are read as code: `var(--ink)` at the start of
    // a stylesheet's line would be a statement, and each line of a catalogue of
    // translations (messages.po) one more, thousands compared with each other
    const plain = SOURCE.test(file), source = (plain ? await ctx.parse?.(file) : null) ?? parseCode(plain ? text : (COMPONENT.test(file) || file.endsWith(".mdx") ? scriptOf(file, text) : null) ?? "", !plain || hasJsx(file));
    const imports = new Map(), shown = new Map(), passed = [], sides = [], local = new Map(), lost = [], outside = new Set();
    // An import of the app's own that isn't there, and the names a package gives
    const own = (asked) => /^\.|^[@~]\/|^\$lib\b/.test(asked) && !NO_CODE.test(asked);
    for (const one of source.statements) {
      const asked = (ts.isImportDeclaration(one) || ts.isExportDeclaration(one)) && one.moduleSpecifier && stringIn(one.moduleSpecifier), from = asked ? resolve(file, asked) : null;
      if (ts.isImportDeclaration(one)) {
        const clause = one.importClause;
        if (!from && asked && clause && !clause.isTypeOnly) { if (/(?:^|\/)_generated\//.test(asked)) continue; if (own(asked)) lost.push(...[clause.name?.text, ...(clause.namedBindings?.elements?.map((e) => e.propertyName?.text ?? e.name.text) ?? (clause.namedBindings ? ["*"] : []))].filter(Boolean).map((name) => `${asked} ${name}`)); else if (!REPLIES.test(asked)) { if (clause.name) outside.add(clause.name.text); if (clause.namedBindings) for (const e of clause.namedBindings.elements ?? [clause.namedBindings]) if (!e.isTypeOnly) outside.add(e.name.text); } }
        if (!from || clause?.isTypeOnly) continue;
        if (!clause) { sides.push(from); continue; }
        if (clause.name) imports.set(clause.name.text, { from, name: "default" });
        const many = clause.namedBindings;
        if (many && ts.isNamespaceImport(many)) imports.set(many.name.text, { from, name: "*" });
        else if (many) for (const e of many.elements) if (!e.isTypeOnly) imports.set(e.name.text, { from, name: (e.propertyName ?? e.name).text });
      } else if (ts.isExportDeclaration(one) && !one.isTypeOnly) {
        if (asked && !from) continue;
        if (!one.exportClause) passed.push(from);
        else if (ts.isNamespaceExport(one.exportClause)) shown.set(one.exportClause.name.text, { from, name: "*" });
        else for (const e of one.exportClause.elements) shown.set(e.name.text, { from, name: (e.propertyName ?? e.name).text });
      } else if (one.modifiers?.some((m) => m.kind === K.DefaultKeyword) && one.name) shown.set("default", { from: null, name: one.name.text });
    }
    const units = unitsIn(source).map((unit) => ({ ...unit, file, table: tableOf(unit, source), joins: isRelations(unit, source), get read() { return (this.made ??= readUnit(unit, source)); } }));
    for (const unit of units) for (const name of unit.names) if (!local.has(name)) local.set(name, unit);
    // Its template may use any of what a component file imports
    return { file, source, units, local, imports, shown, passed, sides, lost, outside, loose: !plain };
  }
  const at = (file) => { if (!files.has(file)) files.set(file, readFile(file)); return files.get(file); };

  // A name a file gives: { here, name } where it is declared, { here, name:
  // "*" } a whole module, or null
  async function given(file, name, depth = 0) {
    const here = depth < 10 ? await at(file) : null;
    if (!here) return null;
    if (name === "*") return { here, name };
    const other = here.shown.get(name);
    if (other) return other.from ? given(other.from, other.name, depth + 1) : meant(here, other.name, depth + 1);
    if (here.local.has(name)) return { here, name };
    for (const from of here.passed) { const found = await given(from, name, depth + 1); if (found) return found; }
    return null;
  }
  // What a name in a file stands for: its own declaration, or an import's
  async function meant(here, name, depth = 0) {
    if (here.local.has(name)) return { here, name };
    const from = here.imports.get(name);
    return from ? (await given(from.from, from.name, depth)) ?? { here: await at(from.from), name: "*" } : null;
  }

  let schemas = null;
  // Prisma's models and Drizzle's tables by the names code calls them
  function tables() {
    return (schemas ??= (async () => {
      const out = new Map();
      for (const file of ctx.joined?.length ? [...ctx.files, ...ctx.joined] : ctx.files) {
        if (file.endsWith(".prisma")) for (const [name, table] of prismaModels((await ctx.read(file)) ?? "")) out.set(`prisma:${name}`, table);
        else if (SOURCE.test(file) && DRIZZLE.test((await ctx.read(file)) ?? "")) for (const unit of (await at(file))?.units ?? []) if (unit.table) out.set(`drizzle:${unit.names[0]}`, unit.table);
      }
      return out;
    })());
  }

  // Everything reached from some places: starts, [{ file, unit? }], a whole
  // file or one unit of it. { units: file → the units' names, keys: the
  // tables, functions and buckets used, each with who uses it (unitKeys:
  // "file\\nname" → keys), paths: the addresses asked for }. ends: units whose
  // own calls aren't followed
  async function from(starts, { ends = null } = {}) {
    const units = new Map(), keys = new Set(), unitKeys = new Map(), paths = new Set(), done = new Set(), entered = new Set(), queue = [];
    const add = (unit) => { if (!done.has(unit)) { done.add(unit); queue.push(unit); } };
    async function enter(here, whole = false) {
      if (!here) return;
      if (!entered.has(here.file)) {
        entered.add(here.file);
        if (!units.has(here.file)) units.set(here.file, new Set());
        for (const unit of here.units) if (unit.side) add(unit);
        for (const file of here.sides) await enter(await at(file));
      }
      const all = `${here.file}\n*`;
      if (!whole || entered.has(all)) return;
      entered.add(all);
      // A module of tables handed on whole (drizzle(client, { schema })) says nothing of which are used
      for (const unit of here.units) if (!unit.table && !unit.joins && !unit.route) add(unit);
      for (const file of here.passed) await enter(await at(file), true);
      for (const { from: file, name } of here.shown.values()) if (file) await into(await given(file, name));
      if (here.loose) for (const { from: file, name } of here.imports.values()) await into((await given(file, name)) ?? { here: await at(file), name: "*" });
    }
    async function into(found, member = null) {
      if (!found?.here) return;
      const { here, name } = found;
      if (name === "*") { if (member) await into((await given(here.file, member)) ?? found); else await enter(here, true); return; }
      await enter(here);
      const unit = here.local.get(name), one = member ? here.local.get(`${name}.${member}`) : null;
      if (!unit) return;
      if (one) { add(one); units.get(here.file).add(name); return; }
      add(unit);
      // An object handed on whole, all of its members with it
      for (const other of here.units) if (other.member && !other.route && other.names[0].startsWith(`${name}.`)) add(other);
    }
    for (const { file, unit } of starts) {
      const here = await at(file);
      if (unit && here?.local.has(unit)) { await enter(null); if (!units.has(file)) units.set(file, new Set()); add(here.local.get(unit)); }
      else await enter(here, true);
    }
    const known = names ? await tables() : new Map();
    while (queue.length) {
      const unit = queue.shift(), here = await at(unit.file);
      if (!units.has(unit.file)) units.set(unit.file, new Set());
      for (const name of unit.side ? ["(loaded)"] : unit.names) units.get(unit.file).add(name);
      // A table points at others: using one is not using those
      if (unit.table) { keys.add(`table:${unit.table}`); continue; }
      if (unit.joins || (ends?.(unit) && !starts.some(({ file }) => file === unit.file))) continue;
      const read = unit.read;
      const mine = new Set([...read.keys, ...[...read.tables].filter((name) => known.has(name)).map((name) => `table:${known.get(name)}`)]);
      for (const { text, callee } of read.strings) for (const path of await addresses(here, unit, text, callee)) paths.add(path);
      for (const asked of read.whole) { const file = resolve(unit.file, asked); if (file) await enter(await at(file), true); }
      for (const use of read.uses) {
        const [name, member] = use.split("."), found = await meant(here, name);
        const table = found && found.name !== "*" ? found.here.local.get(found.name)?.table : found && member ? (await given(found.here.file, member))?.here.local.get(member)?.table : null;
        if (table) mine.add(`table:${table}`);
        if (found && !(found.here === here && unit.names.includes(found.name) && !member)) await into(found, member ?? null);
      }
      for (const key of mine) keys.add(key);
      if (mine.size) for (const name of unit.names) unitKeys.set(`${unit.file}\n${name}`, mine);
    }
    return { units, keys, unitKeys, paths };
  }
  // A constant spelt out: const BASE = process.env.API_URL ?? "/api"
  async function constant(here, name) {
    const found = await meant(here, name), unit = found?.name !== "*" ? found?.here.local.get(found.name) : null;
    if (!unit || !ts.isVariableStatement(unit.node)) return null;
    const node = bare(unit.node.declarationList.declarations.find((d) => ts.isIdentifier(d.name) && d.name.text === found.name)?.initializer);
    return node && ts.isBinaryExpression(node) && [K.QuestionQuestionToken, K.BarBarToken].includes(node.operatorToken.kind) ? stringIn(node.right) : node ? stringIn(node) : null;
  }
  async function filled(here, text) {
    const parts = text.split(NAMED);
    for (let i = 1; i < parts.length; i += 2) parts[i] = (await constant(here, parts[i])) ?? HOLE;
    return parts.join("");
  }
  // What a string may name as an address: itself, and after the base of the
  // wrapper it is given to
  async function addresses(here, unit, text, callee) {
    if (!/[/\u0001]/.test(text) || text.length > 400) return [];
    const said = await filled(here, text), out = [said];
    if (!callee || !/^\/?[\w\u0000]/.test(said) || /^[a-z]+:/i.test(said)) return out;
    const found = callee === "this" ? { here, unit } : await meant(here, callee).then((f) => (f && f.name !== "*" ? { here: f.here, unit: f.here.local.get(f.name) } : null));
    if (!found?.unit) return out;
    // An object's own wrapper may be one of its members
    const base = found.unit.read.base ?? found.here.units.find((u) => u.member && u.names[0].startsWith(`${found.unit.names[0]}.`) && u.read.base)?.read.base;
    if (base) out.push(`${(await filled(found.here, base)).replace(/\/+$/, "")}/${said.replace(/^\/+/, "")}`);
    return out;
  }
  return { from, at, given, meant };
}
