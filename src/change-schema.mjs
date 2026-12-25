// What an edit to the tables an app writes in code (Prisma's schema,
// Drizzle's tables) does, where no migration of the change says it: a table,
// a column or an allowed value that is new or gone, and a column made
// required. In the words a migration's line has.
// Pure. Spec: docs/specs/2026-12-23-backend-changes-design.md
import ts from "typescript";
import { tableOf, unitsIn } from "./code-reach.mjs";
import { tableName } from "./sql-words.mjs";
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
  let block = null;
  for (const [i, whole] of text.split("\n").entries()) {
    const line = squash(whole.replace(/\/\/.*$/, "")), opens = /^(model|enum)\s+(\w+)\s*\{$/.exec(line);
    if (!line) continue;
    if (opens) { block = { kind: opens[1], line: i, name: opens[2], fields: new Map(), links: new Map() }; tables.set(opens[2], block); continue; }
    if (!block) { rest.push(line); continue; }
    if (line === "}") { block = null; continue; }
    const mapped = /^@@map\(\s*(?:name:\s*)?"([^"]+)"/.exec(line)?.[1];
    if (mapped) { block.table = mapped; continue; }
    // An index is nothing a person meets
    if (/^@@index\b/.test(line)) continue;
    const [name, type] = block.kind === "enum" ? [line.split(" ")[0], ""] : /^(\w+)\s+(\S+)/.exec(line)?.slice(1) ?? [];
    if (!name) { rest.push(`${block.name} ${line}`); continue; }
    // project Project @relation(…): the way to another table, and no column
    const to = type.replace(/\W+$/, "");
    if (models.has(to)) { const own = /fields\s*:\s*\[([^\]]*)\]/.exec(line)?.[1]; if (own) block.links.set(squash(own), { line: i, to, act: ACTS[/onDelete\s*:\s*(\w+)/.exec(line)?.[1]] ?? "not allowed" }); continue; }
    const as = /@map\("([^"]+)"\)/.exec(line)?.[1] ?? name;
    block.fields.set(as, { line: i, required: !/[?\]]$/.test(type), ...extras(line, /@default\(((?:[^()]|\([^()]*\))*)\)/, /@unique\b(?:\([^)]*\))?/), said: squash(line.replace(type, type.replace(/\?$/, "")).replace(name, "").replace(/@map\("[^"]+"\)/, "").replace(/@default\((?:[^()]|\([^()]*\))*\)|@unique\b(?:\([^)]*\))?/g, "")), as });
  }
  return { tables, rest: rest.join("\n") };
}
function drizzleIn(text) {
  const source = ts.createSourceFile("a.ts", text, ts.ScriptTarget.Latest, true), tables = new Map(), rest = [], at = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line;
  for (const unit of unitsIn(source)) {
    if (unit.member) continue;
    const table = tableOf(unit, source), call = table && unit.node.declarationList.declarations[0].initializer, columns = call && ts.isCallExpression(call) ? call.arguments[1] : null;
    if (!columns || !ts.isObjectLiteralExpression(columns)) { rest.push(squash(unit.node.getText(source))); continue; }
    const fields = new Map(), links = new Map();
    for (const p of columns.properties) {
      if (!ts.isPropertyAssignment(p)) { rest.push(`${table} ${squash(p.getText(source))}`); continue; }
      const said = squash(p.initializer.getText(source)), as = /^\w+\(\s*["'`]([^"'`]+)["'`]/.exec(said)?.[1];
      const refers = /\.references\(\s*\(\)(?::\s*\w+)?\s*=>\s*(\w+)\.\w+/.exec(said)?.[1], acts = { cascade: "deleted too", "set null": "left empty", "set default": "set to its default" };
      if (refers) links.set(as ?? p.name.getText(source), { line: at(p), to: refers, act: acts[/onDelete\s*:\s*["'`]([\w ]+)["'`]/.exec(said)?.[1]] ?? "not allowed" });
      fields.set(as ?? p.name.getText(source), { line: at(p), required: /\.(?:notNull|primaryKey)\(/.test(said), ...extras(said, /\.default\(((?:[^()]|\([^()]*\))*)\)/, /\.unique\([^)]*\)/), said: said.replace(/\s*\.notNull\(\)/, "").replace(/\s*\.default\((?:[^()]|\([^()]*\))*\)|\s*\.unique\([^)]*\)/g, "").replace(/,?\s*\{\s*onDelete\s*:\s*["'`][\w ]+["'`]\s*,?\s*\}/, ""), as: as ?? p.name.getText(source) });
    }
    tables.set(table, { kind: "model", line: at(unit.node), name: table, fields, links });
    for (const more of call.arguments.slice(2)) rest.push(`${table} ${squash(more.getText(source))}`);
  }
  return { tables, rest: rest.join("\n") };
}

// [{ name, before, after, on, at: { a, b } }], a and b the lines it stands
// on, counted from 0; and whether anything else of the file is another
export function definedLines(file, before, after) {
  const read = file.endsWith(".prisma") ? prismaIn : drizzleIn, [was, now] = [read(before ?? ""), read(after ?? "")], out = [];
  let other = was.rest !== now.rest;
  const say = (block, name, a, b, sides = {}) => out.push({ name, before: null, after: null, ...sides, ...(block.kind === "model" ? { on: `table:${(block.table ?? block.name).toLowerCase()}` } : {}), at: { ...(a === undefined ? {} : { a }), ...(b === undefined ? {} : { b }) } });
  for (const [name, block] of now.tables) {
    const old = was.tables.get(name), T = tableName(block.table ?? name);
    if (!old) { say(block, block.kind === "enum" ? `${T}, allowed values` : `${T}: new table`, undefined, block.line, block.kind === "enum" ? { after: [...block.fields.keys()].join(", ") } : {}); continue; }
    if ((old.table ?? name) !== (block.table ?? name)) other = true;
    for (const [key, field] of block.fields) {
      const had = old.fields.get(key);
      if (!had) say(block, block.kind === "enum" ? `${T}: new value “${key}”` : `${T}: new column “${field.as}”`, undefined, field.line);
      else {
        if (had.required !== field.required) say(block, `${T}: “${field.as}”`, had.line, field.line, { before: had.required ? "required" : "optional", after: field.required ? "required" : "optional" });
        if (had.said !== field.said) other = true;
        if (had.given !== field.given) { if ([had, field].every((f) => f.given !== null)) say(block, `${T}: “${field.as}”, value when left empty`, had.line, field.line, { before: had.given, after: field.given }); else other = true; }
        if (had.only !== field.only) say(block, `${T}: “${field.as}”: ${field.only ? "no two rows the same" : "two rows may be the same now"}`, had.line, field.line);
      }
    }
    for (const [key, link] of block.links ?? []) {
      const had = old.links?.get(key);
      if (had && had.to !== link.to) say(block, `${T}: “${key}” must be in`, had.line, link.line, { before: tableName(had.to), after: tableName(link.to) });
      if (had && had.act !== link.act) say(block, `${T}, when its ${tableName(link.to)} row is deleted`, had.line, link.line, { before: had.act, after: link.act });
    }
    for (const [key, field] of old.fields) if (!block.fields.has(key)) say(block, block.kind === "enum" ? `${T}: value “${key}” removed` : `${T}: column “${field.as}” removed`, field.line);
  }
  for (const [name, block] of was.tables) if (!now.tables.has(name)) say(block, `${tableName(block.table ?? name)}: ${block.kind === "enum" ? "allowed values" : "table"} removed`, block.line);
  return { lines: grouped(out), other };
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
