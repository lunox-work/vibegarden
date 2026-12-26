// What an edit to the tables an app writes in code (Prisma's schema,
// Drizzle's tables) does, where no migration of the change says it: a table,
// a column or an allowed value that is new or gone, and a column made
// required. In the words a migration's line has.
// Pure. Spec: docs/specs/2026-12-23-backend-changes-design.md
import ts from "typescript";
import { tableOf, unitsIn } from "./code-reach.mjs";
import { parseCode } from "./parse-code.mjs";
import { kindWords, tableName } from "./sql-words.mjs";
import { squash } from "./util.mjs";

// Prisma's own words for what becomes of a row whose other one is deleted
const ACTS = { Cascade: "deleted too", SetNull: "left empty", SetDefault: "set to its default", Restrict: "not allowed", NoAction: "not allowed" };
// given: what a column is given when it is left empty, in words, or null
// where they don't say it; only: whether no two rows have the same
function extras(said, gives, only) {
  const of = gives.exec(said)?.[1].trim();
  const words = of === undefined ? "none" : /^["'`]([^"'`$]*)["'`]$/.exec(of)?.[1] ?? (/^-?[\d.]+$|^[A-Za-z_]\w*$/.test(of) ? { true: "yes", false: "no" }[of] ?? of : /^now\(\)/.test(of) ? "the time it is" : null);
  return { given: words === "" ? "empty text" : words, only: only.test(said) };
}

// Both read as { tables: name → { line, fields: name → { line, required,
// said } }, rest }: rest, what of the file isn't a table's column
function prismaIn(text) {
  const tables = new Map(), rest = [], models = new Set([...text.matchAll(/^\s*model\s+(\w+)\s*\{/gm)].map((m) => m[1]));
  let block = null, aside = false;
  for (const [i, whole] of text.split("\n").entries()) {
    const line = squash(whole.replace(/\/\/.*$/, "")), opens = /^(model|enum)\s+(\w+)\s*\{$/.exec(line);
    if (!line) continue;
    if (opens) { block = { kind: opens[1], line: i, name: opens[2], fields: new Map(), links: new Map() }; tables.set(opens[2], block); continue; }
    // How its client is made is nothing a table is
    if (/^generator\s+\w+\s*\{$/.test(line)) { aside = true; continue; }
    if (aside) { aside = line !== "}"; continue; }
    if (!block) { rest.push(line); continue; }
    if (line === "}") { block = null; continue; }
    const mapped = /^@@map\(\s*(?:name:\s*)?"([^"]+)"/.exec(line)?.[1];
    if (mapped) { block.table = mapped; continue; }
    // An index is nothing a person meets
    if (/^@@index\b/.test(line)) continue;
    const alone = /^@@unique\(\s*(?:fields:\s*)?\[([^\]]*)\]/.exec(line)?.[1];
    if (alone) { (block.alone ??= new Map()).set(alone.split(",").map((key) => key.trim().replace(/\(.*$/, "")).sort().join(), i); continue; }
    const [name, type] = block.kind === "enum" ? [line.split(" ")[0], ""] : /^(\w+)\s+(\S+)/.exec(line)?.slice(1) ?? [];
    if (!name) { rest.push(`${block.name} ${line}`); continue; }
    // project Project @relation(…): the way to another table, and no column
    const to = type.replace(/\W+$/, "");
    if (models.has(to)) { const own = /fields\s*:\s*\[([^\]]*)\]/.exec(line)?.[1]; if (own) block.links.set(squash(own), { line: i, to, act: ACTS[/onDelete\s*:\s*(\w+)/.exec(line)?.[1]] ?? "not allowed" }); continue; }
    const as = /@map\("([^"]+)"\)/.exec(line)?.[1] ?? name;
    block.fields.set(as, { line: i, required: !/[?\]]$/.test(type), ...extras(line, /@default\(((?:[^()]|\([^()]*\))*)\)/, /@unique\b(?:\([^)]*\))?/), kind: block.kind === "enum" ? "" : type.replace(/\?$/, ""), said: squash(line.replace(type, "").replace(name, "").replace(/@map\("[^"]+"\)/, "").replace(/@default\((?:[^()]|\([^()]*\))*\)|@unique\b(?:\([^)]*\))?/g, "")), as });
  }
  return { tables, rest: rest.join("\n") };
}
function drizzleIn(text) {
  const source = parseCode(text, false), tables = new Map(), rest = [], at = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line;
  for (const unit of unitsIn(source)) {
    if (unit.member) continue;
    // pgEnum("status", ["live", "archived"])
    const made = unit.node.declarationList?.declarations[0]?.initializer;
    if (made && ts.isCallExpression(made) && /(?:^|\.)(?:pg|mysql)Enum$/.test(made.expression.getText(source)) && made.arguments[1] && ts.isArrayLiteralExpression(made.arguments[1]) && made.arguments[1].elements.every(ts.isStringLiteralLike)) {
      const name = ts.isStringLiteralLike(made.arguments[0]) ? made.arguments[0].text : unit.names[0];
      tables.set(`enum ${name}`, { kind: "enum", line: at(unit.node), name, table: name, fields: new Map(made.arguments[1].elements.map((e) => [e.text, { line: at(e), as: e.text }])), links: new Map() });
      continue;
    }
    const table = tableOf(unit, source), call = table && unit.node.declarationList.declarations[0].initializer, columns = call && ts.isCallExpression(call) ? call.arguments[1] : null;
    if (!columns || !ts.isObjectLiteralExpression(columns)) { rest.push(squash(unit.node.getText(source))); continue; }
    const fields = new Map(), links = new Map();
    for (const p of columns.properties) {
      if (!ts.isPropertyAssignment(p)) { rest.push(`${table} ${squash(p.getText(source))}`); continue; }
      const said = squash(p.initializer.getText(source)), as = /^\w+\(\s*["'`]([^"'`]+)["'`]/.exec(said)?.[1];
      const refers = /\.references\(\s*\(\)(?::\s*\w+)?\s*=>\s*(\w+)\.\w+/.exec(said)?.[1], acts = { cascade: "deleted too", "set null": "left empty", "set default": "set to its default" };
      if (refers) links.set(as ?? p.name.getText(source), { line: at(p), to: refers, act: acts[/onDelete\s*:\s*["'`]([\w ]+)["'`]/.exec(said)?.[1]] ?? "not allowed" });
      fields.set(as ?? p.name.getText(source), { line: at(p), required: /\.(?:notNull|primaryKey)\(/.test(said), ...extras(said, /\.default\(((?:[^()]|\([^()]*\))*)\)/, /\.unique\([^)]*\)/), kind: /^\w+/.exec(said)?.[0] ?? "", choices: /\benum\s*:\s*\[([^\]]*)\]/.exec(said)?.[1].split(",").map((one) => one.trim().replace(/^["'`]|["'`]$/g, "")).filter(Boolean).join(", ") ?? null, said: said.replace(/^\w+/, "").replace(/,?\s*\{\s*enum\s*:\s*\[[^\]]*\]\s*,?\s*\}/, "").replace(/\s*\.\$type<(?:[^<>]|<[^<>]*>)*>\(\)/, "").replace(/\s*\.notNull\(\)/, "").replace(/\s*\.default\((?:[^()]|\([^()]*\))*\)|\s*\.unique\([^)]*\)/g, "").replace(/,?\s*\{\s*onDelete\s*:\s*["'`][\w ]+["'`]\s*,?\s*\}/, ""), as: as ?? p.name.getText(source) });
    }
    tables.set(table, { kind: "model", line: at(unit.node), name: table, fields, links });
    for (const more of call.arguments.slice(2)) {
      const alone = tables.get(table).alone = new Map();
      // Two rows kept from being the same is met by a person; an index is not
      const left = squash(more.getText(source)).replace(/(?:\w+\s*:\s*)?\b(uniqueIndex|unique|index)\((?:[^()]|\([^()]*\))*\)(?:\.using\([^()]*\))?\.on\(((?:[^()]|\([^()]*\))*)\),?/g, (whole, how, keys) => { if (how !== "index") alone.set(keys.split(",").map((key) => key.trim().split(".").at(-1).replace(/\W+$/, "")).sort().join(), at(more)); return ""; });
      if (/\w/.test(left.replace(/^\(?\s*\w+\s*\)?\s*=>/, ""))) rest.push(`${table} ${left}`);
    }
  }
  return { tables, rest: rest.join("\n") };
}

// new Schema({ title: { type: String, required: true } }) of Mongoose, and
// Convex's words: defineTable({ text: v.optional(v.string()) })
export const DOCUMENTS = /\bnew\s+(?:\w+\.)?Schema\s*(?:<[^>]*>)?\(|\bdefineTable\s*\(/;
function documentsIn(text) {
  const source = parseCode(text, false), tables = new Map(), left = [], at = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line, models = new Map();
  for (const m of text.matchAll(/\bmodel\s*(?:<[^>]*>)?\(\s*["'`](\w+)["'`]\s*,\s*(\w+)/g)) models.set(m[2], m[1]);
  const field = (node) => {
    let of = node, required = false, kind = "", given = null, only = false, choices = null, to = null;
    const get = (o, key) => o.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText(source) === key)?.initializer, yes = (n) => !!n && (n.kind === ts.SyntaxKind.TrueKeyword || (ts.isArrayLiteralExpression(n) && n.elements[0]?.kind === ts.SyntaxKind.TrueKeyword)), last = (n) => n.getText(source).split(".").at(-1);
    if (/^v\./.test(of.getText(source))) { const said = squash(of.getText(source)), bared = said.replace(/^v\.optional\((.*)\)$/, "$1"); return { required: said === bared, kind: /^v\.(\w+)/.exec(bared)[1], given, only, choices: /^v\.union\((v\.literal\(.*)\)$/.test(bared) ? [...bared.matchAll(/literal\(["'`]([^"'`]+)/g)].map((m) => m[1]).join(", ") : null, said }; }
    if (ts.isArrayLiteralExpression(of)) return { required, kind: "list", given, only, choices, said: squash(of.getText(source)) };
    if (ts.isObjectLiteralExpression(of)) {
      const type = get(of, "type"), list = get(of, "enum"), start = get(of, "default");
      required = yes(get(of, "required")); only = yes(get(of, "unique")); to = get(of, "ref");
      kind = !type ? "record" : ts.isArrayLiteralExpression(type) ? "list" : last(type);
      given = start && !/[(>]/.test(start.getText(source)) ? ({ '""': "empty text", "''": "empty text", "[]": "an empty list", null: "nothing" })[squash(start.getText(source))] ?? squash(start.getText(source)).replace(/^["'`]|["'`]$/g, "") : null;
      choices = list && ts.isArrayLiteralExpression(list) && list.elements.every(ts.isStringLiteralLike) ? list.elements.map((e) => e.text).join(", ") : null;
    } else kind = last(of);
    return { required, kind, given, only, choices, said: squash(of.getText(source)) };
  };
  const holes = [];
  (function walk(node) {
    const call = (ts.isNewExpression(node) && /(?:^|\.)Schema$/.test(node.expression.getText(source))) || (ts.isCallExpression(node) && node.expression.getText(source) === "defineTable") ? node : null, columns = call?.arguments?.[0];
    if (columns && ts.isObjectLiteralExpression(columns)) {
      let up = node.parent; while (up && !ts.isVariableDeclaration(up) && !ts.isPropertyAssignment(up) && !ts.isStatement(up)) up = up.parent;
      const own = up && !ts.isStatement(up) ? up.name.getText(source).replace(/["']/g, "") : null, name = own && (models.get(own) ?? own.replace(/_?[sS]chema$/, ""));
      if (name) {
        const fields = new Map();
        for (const p of columns.properties) if (ts.isPropertyAssignment(p)) fields.set(p.name.getText(source).replace(/["']/g, ""), { line: at(p), ...field(p.initializer), as: p.name.getText(source).replace(/["']/g, "") }); else left.push(squash(p.getText(source)));
        tables.set(name, { kind: "model", line: at(node), name, table: name, fields, links: new Map() });
        holes.push([columns.getStart(source), columns.getEnd()]);
      }
    }
    ts.forEachChild(node, walk);
  })(source);
  let rest = text;
  for (const [from, to] of holes.sort((a, b) => b[0] - a[0])) rest = `${rest.slice(0, from)}{}${rest.slice(to)}`;
  return { tables, rest: `${squash(rest)}\n${left.join("\n")}` };
}

// What each calls a kind of value, as a database does (sql-words.mjs)
const KIND_OF = { Int: "int4", BigInt: "int8", Float: "float8", Decimal: "numeric", String: "text", Boolean: "bool", DateTime: "timestamptz", Json: "jsonb", integer: "int4", serial: "int4", smallint: "int2", bigint: "int8", bigserial: "int8", decimal: "numeric", doublePrecision: "float8", boolean: "bool", timestamp: "timestamptz", json: "jsonb" };
// [{ name, before, after, on, at: { a, b } }], a and b the lines it stands
// on, counted from 0; and whether anything else of the file is another
export function definedLines(file, before, after) {
  const read = file.endsWith(".prisma") ? prismaIn : DOCUMENTS.test(after ?? before ?? "") ? documentsIn : drizzleIn, [was, now] = [read(before ?? ""), read(after ?? "")], out = [];
  let other = was.rest !== now.rest;
  const say = (block, name, a, b, sides = {}) => out.push({ name, before: null, after: null, ...sides, ...(block.kind === "model" ? { on: `table:${(block.table ?? block.name).toLowerCase()}` } : {}), at: { ...(a === undefined ? {} : { a }), ...(b === undefined ? {} : { b }) } });
  for (const [name, block] of now.tables) {
    const old = was.tables.get(name), T = tableName(block.table ?? name);
    if (!old) { say(block, block.kind === "enum" ? `New set of values “${T}”` : `${T}: new table`, undefined, block.line, block.kind === "enum" ? { after: [...block.fields.keys()].join(", ") } : {}); continue; }
    if ((old.table ?? name) !== (block.table ?? name)) other = true;
    for (const [key, field] of block.fields) {
      const had = old.fields.get(key);
      if (!had) say(block, block.kind === "enum" ? `${T}: new value “${key}”` : `${T}: new column “${field.as}”`, undefined, field.line);
      else {
        if (had.required !== field.required) say(block, `${T}: “${field.as}”`, had.line, field.line, { before: had.required ? "required" : "optional", after: field.required ? "required" : "optional" });
        if (had.kind !== field.kind) { const [b, a] = [had, field].map((f) => kindWords(KIND_OF[f.kind] ?? f.kind)); say(block, `${T}: “${field.as}”, kind of value${b === a ? ": changed" : ""}`, had.line, field.line, b === a ? {} : { before: b, after: a }); }
        else if (had.said !== field.said) other = true;
        if ((had.choices ?? null) !== (field.choices ?? null) && had.kind === field.kind) say(block, `${T}: “${field.as}”, allowed values`, had.line, field.line, { before: had.choices ?? "any", after: field.choices ?? "any" });
        if (had.given !== field.given) { if ([had, field].every((f) => f.given !== null)) say(block, `${T}: “${field.as}”, value when left empty`, had.line, field.line, { before: had.given, after: field.given }); else other = true; }
        if (had.only !== field.only) say(block, `${T}: “${field.as}”: ${field.only ? "no two rows the same" : "two rows may be the same now"}`, had.line, field.line);
      }
    }
    const both = (keys) => keys.split(",").map((key) => `“${key}”`).join(", ").replace(/, ([^,]*)$/, " and $1");
    for (const [key, at] of block.alone ?? []) if (!old.alone?.has(key)) say(block, `${T}: ${both(key)}: no two rows the same`, undefined, at);
    for (const [key, at] of old.alone ?? []) if (!block.alone?.has(key)) say(block, `${T}: ${both(key)}: two rows may be the same now`, at);
    for (const [key, link] of block.links ?? []) {
      const had = old.links?.get(key);
      if (had && had.to !== link.to) say(block, `${T}: “${key}” must be in`, had.line, link.line, { before: tableName(had.to), after: tableName(link.to) });
      if (had && had.act !== link.act) say(block, `${T}, when its ${tableName(link.to)} row is deleted`, had.line, link.line, { before: had.act, after: link.act });
    }
    for (const [key, field] of old.fields) if (!block.fields.has(key)) say(block, block.kind === "enum" ? `${T}: value “${key}” removed` : `${T}: column “${field.as}” removed`, field.line);
  }
  for (const [name, block] of was.tables) if (!now.tables.has(name)) say(block, `${tableName(block.table ?? name)}: ${block.kind === "enum" ? "allowed values" : "table"} removed`, block.line);
  return { lines: grouped(out), other, rest: was.rest !== now.rest };
}
// Many columns of one table at once are said as a number
const MANY = 3;
function grouped(lines) {
  const kindOf = (l) => { const m = /^(.+): (?:new column|column) “[^”]+”( removed)?$/.exec(l.name); return m && `${m[1]}: # ${m[2] ? "columns removed" : "new columns"}`; };
  const counts = new Map(), told = new Set();
  for (const l of lines) if (kindOf(l)) counts.set(kindOf(l), (counts.get(kindOf(l)) ?? 0) + 1);
  return lines.flatMap((l) => {
    const kind = kindOf(l);
    if (!(counts.get(kind) > MANY)) return [l];
    if (told.has(kind)) return [];
    told.add(kind);
    return [{ ...l, name: kind.replace("#", counts.get(kind)) }];
  });
}
